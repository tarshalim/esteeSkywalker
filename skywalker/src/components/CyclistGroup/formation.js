/**
 * Group-ride formation, in rider widths (--rider-w). The group is anchored on the middle
 * rider; `offset` is how far ahead (+) or behind (-) of it each rider rides when heading
 * right, and `lift` raises riders further back so they read as being further up the trail.
 * When the group turns round the riders stay where they are and just face the other way,
 * so the back of the group becomes its front.
 */
export const RIDE_SPACING = 0.45;

export const FORMATION = [
  { rider: "mum", offset: RIDE_SPACING, lift: 0 },
  { rider: "isaac", offset: 0, lift: 0.08, startTurn: 0 },
  // A quarter of a pedal stroke out of step with Isaac (her far crank sits at 225°, his at
  // 150°; 165° puts hers at 60°), so their legs never move together.
  { rider: "tarsha", offset: -RIDE_SPACING, lift: 0.16, startTurn: (165 * Math.PI) / 180 },
];

/** How far the front of the group reaches ahead of its anchor, in rider widths. */
export const GROUP_LEAD = Math.max(...FORMATION.map((slot) => slot.offset));
