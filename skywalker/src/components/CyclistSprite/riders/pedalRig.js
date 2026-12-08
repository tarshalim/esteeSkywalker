/**
 * Two-bone leg rig for the SVG riders (everything except Mum, who is a Lottie file).
 *
 * Each foot travels round its own oval (the same kind of path Mum's Lottie feet follow); the
 * knee is solved so the thigh stays pinned at the hip. A leg's rest pose (phase 0) is exactly
 * the pose drawn in the artwork. All coordinates are in the artwork's own SVG units.
 */

/** One pedal stroke, matching Mum's Lottie (116 frames at 100fps). */
export const PEDAL_PERIOD_S = 1.16;
/** Mum speeds her Lottie up to 1.4x while moving. */
export const MOVING_SPEED = 1.4;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (v) => Math.hypot(v[0], v[1]);
const ang = (v) => Math.atan2(v[1], v[0]);
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const deg = (r) => (r * 180) / Math.PI;

/**
 * Precomputes bone lengths, the knee's bend side and the oval's centre for a leg. Without a
 * `center` the oval passes through the drawn foot at phase0; with one (e.g. the chainring)
 * the foot starts on the oval at phase0 instead.
 */
export function prepareLeg({ hip, knee, foot, orbit, phase0, center: fixedCenter }) {
  const thigh = len(sub(knee, hip));
  const shin = len(sub(foot, knee));
  const bend = Math.sign(cross(sub(foot, hip), sub(knee, hip))) || 1;
  const center = fixedCenter ?? [foot[0] - orbit.rx * Math.cos(phase0), foot[1] - orbit.ry * Math.sin(phase0)];
  return { hip, knee, foot, orbit, phase0, thigh, shin, bend, center };
}

/**
 * Pose of a prepared leg after the crank has turned `turn` radians. Positive turns pedal
 * forward for art that faces left (anticlockwise on screen, like Mum's feet).
 * Returns SVG transforms for the thigh and the shin (shin, sock and shoe move as one).
 */
export function poseLeg(leg, turn) {
  const { hip, knee: knee0, foot: foot0, orbit, phase0, thigh, shin, bend, center } = leg;
  const a = phase0 - turn;
  const target = [center[0] + orbit.rx * Math.cos(a), center[1] + orbit.ry * Math.sin(a)];

  const toTarget = sub(target, hip);
  const reach = Math.min(Math.max(len(toTarget), Math.abs(thigh - shin) + 0.01), thigh + shin - 0.01);
  const cosHip = (thigh * thigh + reach * reach - shin * shin) / (2 * thigh * reach);
  const thighAngle = ang(toTarget) + bend * Math.acos(Math.min(Math.max(cosHip, -1), 1));
  const knee = [hip[0] + thigh * Math.cos(thighAngle), hip[1] + thigh * Math.sin(thighAngle)];

  const thighTurn = deg(thighAngle - ang(sub(knee0, hip)));
  const shinTurn = deg(ang(sub(target, knee)) - ang(sub(foot0, knee0)));
  return {
    reach: len(toTarget) / (thigh + shin),
    thigh: `rotate(${thighTurn.toFixed(2)} ${hip[0]} ${hip[1]})`,
    shin: `translate(${(knee[0] - knee0[0]).toFixed(2)} ${(knee[1] - knee0[1]).toFixed(2)}) rotate(${shinTurn.toFixed(2)} ${knee0[0]} ${knee0[1]})`,
  };
}
