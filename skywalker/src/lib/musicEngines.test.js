import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMusicEngine } from "./musicEngines";

// Fake DOM, YouTube IFrame API and Spotify iFrame API: just enough for the
// engines to run in Node, with each player's calls recorded.

function fakeElement(tag) {
  return {
    tag,
    children: [],
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    remove() {},
  };
}

const PlayerState = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 };

class FakeYouTubePlayer {
  static last = null;

  constructor(host, { videoId, playerVars, events }) {
    Object.assign(this, { host, videoId, playerVars, events, time: 0, state: PlayerState.UNSTARTED, calls: [] });
    FakeYouTubePlayer.last = this;
  }
  getVideoData() {
    return { title: "A song" };
  }
  getCurrentTime() {
    return this.time;
  }
  getPlayerState() {
    return this.state;
  }
  seekTo(sec) {
    this.calls.push(["seekTo", sec]);
    this.time = sec;
  }
  playVideo() {
    this.calls.push(["playVideo"]);
  }
  pauseVideo() {
    this.calls.push(["pauseVideo"]);
  }
  destroy() {}
  // What the real player does: report a state, optionally at a position.
  ready() {
    this.events.onReady({ target: this });
  }
  setState(state, time = this.time) {
    this.state = state;
    this.time = time;
    this.events.onStateChange({ data: state });
  }
}

class FakeSpotifyController {
  static last = null;

  constructor(opts) {
    this.opts = opts;
    this.listeners = {};
    this.calls = [];
    FakeSpotifyController.last = this;
  }
  addListener(type, fn) {
    this.listeners[type] = fn;
  }
  emit(type, data) {
    this.listeners[type]?.({ data });
  }
  update(positionSec, { paused = false, durationSec = 200 } = {}) {
    this.emit("playback_update", { isPaused: paused, position: positionSec * 1000, duration: durationSec * 1000 });
  }
  play() {
    this.calls.push(["play"]);
  }
  resume() {
    this.calls.push(["resume"]);
  }
  pause() {
    this.calls.push(["pause"]);
  }
  seek(sec) {
    this.calls.push(["seek", sec]);
  }
  destroy() {}
}

const FakeSpotifyApi = {
  createController(host, opts, ready) {
    ready(new FakeSpotifyController(opts));
  },
};

async function flush() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

function callbacks() {
  return { onPlay: vi.fn(), onPause: vi.fn(), onBlocked: vi.fn(), onError: vi.fn(), onTitle: vi.fn() };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { YT: { Player: FakeYouTubePlayer, PlayerState } });
  vi.stubGlobal("document", { createElement: fakeElement, head: fakeElement("head") });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function youTube(music, options) {
  const cb = callbacks();
  const engine = createMusicEngine({ type: "youtube", id: "abc", ...music }, fakeElement("div"), cb, options);
  await flush();
  return { engine, cb, player: FakeYouTubePlayer.last };
}

async function spotify(music) {
  const cb = callbacks();
  const engine = createMusicEngine({ type: "spotify", id: "trk", ...music }, fakeElement("div"), cb);
  // The API script loads once per page; the first engine waits for its ready callback.
  window.onSpotifyIframeApiReady?.(FakeSpotifyApi);
  await flush();
  const ctrl = FakeSpotifyController.last;
  ctrl.emit("ready");
  return { engine, cb, ctrl };
}

describe("YouTube engine", () => {
  it("loops an untrimmed track natively and autoplays", async () => {
    const { cb, player } = await youTube({});
    expect(player.playerVars).toMatchObject({ autoplay: 1, loop: 1, playlist: "abc" });
    expect(player.playerVars.start).toBeUndefined();
    expect(player.playerVars.end).toBeUndefined();
    player.ready();
    expect(cb.onTitle).toHaveBeenCalledWith("A song");
    expect(player.calls).toEqual([["playVideo"]]);
    player.setState(PlayerState.PLAYING, 3);
    expect(cb.onPlay).toHaveBeenCalledTimes(1);
    expect(player.calls).toEqual([["playVideo"]]); // no seeking without a trim
  });

  it("reports a refused autoplay after the grace period", async () => {
    const { cb, player } = await youTube({});
    player.ready();
    vi.advanceTimersByTime(1500);
    expect(cb.onBlocked).toHaveBeenCalledTimes(1);
  });

  it("loops a trimmed segment by seeking back to its start", async () => {
    const { cb, player } = await youTube({ startSec: 10, endSec: 20.4, loop: true });
    // The player only takes whole seconds; the native loop would restart at 0:00.
    expect(player.playerVars).toMatchObject({ start: 10, end: 21 });
    expect(player.playerVars.loop).toBeUndefined();
    player.ready();
    player.setState(PlayerState.PLAYING, 10);
    player.calls.length = 0;

    player.time = 15;
    vi.advanceTimersByTime(250);
    expect(player.calls).toEqual([]);
    player.time = 20.5;
    vi.advanceTimersByTime(250);
    expect(player.calls).toEqual([["seekTo", 10], ["playVideo"]]);
    expect(cb.onPause).not.toHaveBeenCalled();
  });

  it("starts at a fractional trim start, not the whole second before it", async () => {
    const { player } = await youTube({ startSec: 45.5, endSec: 60 });
    expect(player.playerVars.start).toBe(45);
    player.ready();
    player.setState(PlayerState.PLAYING, 45);
    expect(player.calls).toContainEqual(["seekTo", 45.5]);
  });

  it("stops a non-looping segment at its end, and any later play starts it over", async () => {
    const { engine, cb, player } = await youTube({ startSec: 10, endSec: 20, loop: false }, { autoplay: false, controls: true });
    player.ready();
    player.setState(PlayerState.PLAYING, 10);
    player.time = 20;
    vi.advanceTimersByTime(250);
    expect(player.calls.at(-1)).toEqual(["pauseVideo"]);
    player.setState(PlayerState.PAUSED);
    expect(cb.onPause).toHaveBeenCalledTimes(1);

    // The embed's own play button resumes at the end: it must restart, not pause again.
    player.calls.length = 0;
    player.setState(PlayerState.PLAYING);
    expect(player.calls).toEqual([["seekTo", 10]]);
    vi.advanceTimersByTime(250);
    expect(player.calls).toEqual([["seekTo", 10]]);

    // Same through the widget's play().
    player.time = 20;
    vi.advanceTimersByTime(250);
    player.setState(PlayerState.PAUSED);
    player.calls.length = 0;
    engine.play();
    expect(player.calls).toEqual([["seekTo", 10], ["playVideo"]]);
  });

  it("restarts a looping segment that runs into the video's own end", async () => {
    const { cb, player } = await youTube({ startSec: 30, loop: true });
    player.ready();
    player.setState(PlayerState.PLAYING, 30);
    player.calls.length = 0;
    player.setState(PlayerState.ENDED, 200);
    expect(player.calls).toEqual([["seekTo", 30], ["playVideo"]]);
    expect(cb.onPause).not.toHaveBeenCalled();
  });
});

describe("Spotify engine", () => {
  it("waits for a tap, then jumps to the trim start", async () => {
    const { engine, cb, ctrl } = await spotify({ startSec: 30, endSec: 60 });
    expect(ctrl.opts.uri).toBe("spotify:track:trk");
    expect(cb.onBlocked).toHaveBeenCalledTimes(1);
    engine.play();
    expect(ctrl.calls).toEqual([["play"]]);
    ctrl.update(0);
    expect(cb.onPlay).toHaveBeenCalledTimes(1);
    expect(ctrl.calls.at(-1)).toEqual(["seek", 30]);
    // Updates that lag the seek are ignored for a moment, so the seek isn't repeated.
    ctrl.update(0.5);
    expect(ctrl.calls.filter(([c]) => c === "seek")).toHaveLength(1);
  });

  it("loops a trimmed segment and an untrimmed track", async () => {
    const trimmed = await spotify({ startSec: 30, endSec: 60, loop: true });
    trimmed.engine.play();
    trimmed.ctrl.update(45);
    trimmed.ctrl.update(60.2);
    expect(trimmed.ctrl.calls.at(-1)).toEqual(["seek", 30]);

    const whole = await spotify({});
    whole.engine.play();
    whole.ctrl.update(100);
    expect(whole.ctrl.calls).toEqual([["play"]]);
    whole.ctrl.update(199.3); // within the end margin of a 200 s track
    expect(whole.ctrl.calls.at(-1)).toEqual(["seek", 0]);
  });

  it("stops a non-looping segment once, and a play from the embed afterwards starts it over", async () => {
    const { engine, cb, ctrl } = await spotify({ startSec: 30, endSec: 60, loop: false });
    engine.play();
    ctrl.update(31);
    ctrl.update(60.1);
    ctrl.update(60.6); // still playing until the pause lands
    expect(ctrl.calls.filter(([c]) => c === "pause")).toHaveLength(1);
    ctrl.update(60.6, { paused: true });
    expect(cb.onPause).toHaveBeenCalledTimes(1);

    // The reader presses play in the Spotify embed itself, at the end of the segment.
    ctrl.calls.length = 0;
    ctrl.update(60.6);
    expect(ctrl.calls).toEqual([["seek", 30]]);
    expect(cb.onPlay).toHaveBeenCalledTimes(2);
  });

  it("restarts a looping track that ran out between position updates", async () => {
    const { engine, cb, ctrl } = await spotify({ loop: true });
    engine.play();
    ctrl.update(198.5, { durationSec: 200 }); // not yet within the 0.75 s margin
    ctrl.update(0, { paused: true, durationSec: 200 }); // the track ended
    expect(ctrl.calls.at(-1)).toEqual(["play"]);
    expect(cb.onPause).not.toHaveBeenCalled();
  });

  it("keeps a pause the reader asked for near the end", async () => {
    const { engine, cb, ctrl } = await spotify({ loop: true });
    engine.play();
    ctrl.update(198.5);
    engine.pause();
    ctrl.update(198.6, { paused: true });
    expect(cb.onPause).toHaveBeenCalledTimes(1);
    expect(ctrl.calls).toEqual([["play"], ["pause"]]);
  });
});
