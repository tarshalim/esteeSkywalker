import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COUNTRIES_URL, createCountriesLoader, retryDelayMs, subscribeCountries } from "./countriesLoader";
import { countryList } from "./geo";

const publicFile = (path) => new URL(`../../public${path}`, import.meta.url);
const realBody = readFileSync(publicFile(COUNTRIES_URL), "utf8");

const jsonResponse = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  json: async () => (typeof body === "string" ? JSON.parse(body) : body),
});
const htmlResponse = () => ({ ok: true, status: 200, json: async () => JSON.parse("<!doctype html><html></html>") });

describe("public globe assets", () => {
  it("countries.geojson is a FeatureCollection every country lookup can use", () => {
    const { type, features } = JSON.parse(realBody);
    expect(type).toBe("FeatureCollection");
    expect(features.length).toBeGreaterThan(150);
    for (const f of features) expect(["Polygon", "MultiPolygon"]).toContain(f.geometry?.type);
    const list = countryList(features);
    expect(list.length).toBeGreaterThan(150);
    expect(list.map((c) => c.code)).toEqual(expect.arrayContaining(["FR", "NO", "JP", "US", "AU"]));
  });

  it("the globe's night-sky backdrop exists where GlobeMap.css points", () => {
    const css = readFileSync(new URL("../components/GlobeMap/GlobeMap.css", import.meta.url), "utf8");
    const paths = [...css.matchAll(/url\("(\/[^"]+)"\)/g)].map((m) => m[1]);
    expect(paths).toContain("/textures/night-sky.jpg");
    for (const path of paths) expect(existsSync(publicFile(path)), path).toBe(true);
  });
});

describe("createCountriesLoader", () => {
  it("fetches the real file once and shares it between callers", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(realBody));
    const load = createCountriesLoader(fetchImpl);
    const [a, b] = await Promise.all([load(), load()]);
    expect(a).toBe(b);
    expect(a.length).toBe(JSON.parse(realBody).features.length);
    await load();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(COUNTRIES_URL);
  });

  it.each([
    ["a network error", async () => Promise.reject(new TypeError("Failed to fetch"))],
    ["an HTTP error with a JSON body", async () => jsonResponse({ error: "not found" }, { ok: false, status: 404 })],
    ["an SPA fallback page", async () => htmlResponse()],
    ["JSON without features", async () => jsonResponse({ message: "rate limited" })],
    ["a throwing fetch", () => { throw new Error("sync"); }],
  ])("rejects on %s and fetches again next time", async (_name, bad) => {
    const fetchImpl = vi.fn(bad);
    const load = createCountriesLoader(fetchImpl);
    await expect(load()).rejects.toThrow();
    fetchImpl.mockImplementation(async () => jsonResponse(realBody));
    await expect(load()).resolves.toHaveLength(JSON.parse(realBody).features.length);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("subscribeCountries", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const fakeWindow = () => {
    const listeners = new Set();
    return {
      addEventListener: (type, fn) => type === "online" && listeners.add(fn),
      removeEventListener: (type, fn) => type === "online" && listeners.delete(fn),
      goOnline: () => [...listeners].forEach((fn) => fn()),
      listeners,
    };
  };
  const features = [{ id: 1 }];

  it("backs off 2 s, 4 s, 8 s … up to 30 s", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(retryDelayMs)).toEqual([2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it("retries a failed load until it works, reporting the error once", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("a")).mockRejectedValueOnce(new Error("b")).mockResolvedValue(features);
    const onFeatures = vi.fn();
    const onError = vi.fn();
    const win = fakeWindow();
    subscribeCountries(onFeatures, { load, onError, win });

    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onFeatures).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1999);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(load).toHaveBeenCalledTimes(3);
    expect(onFeatures).toHaveBeenCalledWith(features);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(win.listeners.size).toBe(0);
    await vi.advanceTimersByTimeAsync(60000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("retries at once when the browser comes back online, without doubling up", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(features);
    const onFeatures = vi.fn();
    const win = fakeWindow();
    subscribeCountries(onFeatures, { load, win });
    await vi.advanceTimersByTimeAsync(0);

    win.goOnline();
    win.goOnline(); // a second event while that load is in flight is ignored
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(2);
    expect(onFeatures).toHaveBeenCalledWith(features);
    await vi.advanceTimersByTimeAsync(60000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("stops retrying and never calls back after unsubscribe", async () => {
    let resolve;
    const load = vi.fn().mockRejectedValueOnce(new Error("a")).mockImplementation(() => new Promise((r) => (resolve = r)));
    const onFeatures = vi.fn();
    const win = fakeWindow();
    const stop = subscribeCountries(onFeatures, { load, win });
    await vi.advanceTimersByTimeAsync(2000);
    expect(load).toHaveBeenCalledTimes(2);
    stop();
    resolve(features);
    await vi.advanceTimersByTimeAsync(60000);
    expect(onFeatures).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(2);
    expect(win.listeners.size).toBe(0);
  });

  it("works without a window (tests, SSR)", async () => {
    const onFeatures = vi.fn();
    subscribeCountries(onFeatures, { load: async () => features, win: undefined });
    await vi.advanceTimersByTimeAsync(0);
    expect(onFeatures).toHaveBeenCalledWith(features);
  });
});
