import isaacSvg from "./isaac.svg?raw";
import tarshaSvg from "./tarsha.svg?raw";

/**
 * The SVG riders. Each SVG has its legs split into data-part groups (far-thigh, far-shin,
 * near-thigh, near-shin) that pedalRig.js poses every frame. Joint points are in the SVG's
 * own units, read off the original artwork.
 *
 * `scale` sizes a rider against Mum (1 = Mum's sprite width) so all three bikes match;
 * The far leg is drawn at phase0; the near leg is half a turn round from it.
 */
const orbit = (wheelRadius, k) => ({ rx: k * wheelRadius, ry: k * wheelRadius * 0.55 });

export const SVG_RIDERS = {
  isaac: {
    svg: isaacSvg,
    scale: 0.9,
    legs: {
      far: { hip: [300, 212], knee: [252, 262], foot: [222, 349], orbit: orbit(104, 0.38), phase0: (150 * Math.PI) / 180 },
      near: { hip: [292, 200], knee: [228, 248], foot: [283, 360], orbit: orbit(104, 0.38), phase0: (330 * Math.PI) / 180 },
    },
  },
  tarsha: {
    svg: tarshaSvg,
    scale: 0.89,
    legs: {
      // Her drawn feet sit either side of the chainring, so both ovals share its centre.
      far: { hip: [310, 223], knee: [246, 237], foot: [300, 340], center: [318, 382], orbit: orbit(109, 0.4), phase0: (225 * Math.PI) / 180 },
      near: { hip: [335, 250], knee: [288, 303], foot: [345, 415], center: [318, 382], orbit: orbit(109, 0.4), phase0: (45 * Math.PI) / 180 },
    },
  },
};
