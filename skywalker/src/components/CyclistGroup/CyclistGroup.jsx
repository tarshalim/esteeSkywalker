import CyclistSprite from "../CyclistSprite/CyclistSprite";
import { FORMATION } from "./formation";
import "./CyclistGroup.css";

/**
 * Mum, Isaac and Tarsha on a group ride, staggered one behind another. Position the group
 * like a single inline sprite: its box is one rider wide and ends at the tyres.
 */
export default function CyclistGroup({ isMoving, direction }) {
  return (
    <div className="cyclist-group">
      {FORMATION.map(({ rider, offset, lift, startTurn }, i) => (
        <div
          key={rider}
          className="cyclist-group-slot"
          style={{ "--offset": offset, "--lift": lift, zIndex: FORMATION.length - i }}
        >
          <CyclistSprite rider={rider} isMoving={isMoving} direction={direction} startTurn={startTurn} inline />
        </div>
      ))}
    </div>
  );
}
