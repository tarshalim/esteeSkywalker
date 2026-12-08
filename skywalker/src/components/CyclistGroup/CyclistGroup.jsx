import CyclistSprite from "../CyclistSprite/CyclistSprite";
import { FORMATION } from "./formation";
import { useRiderCount } from "../../lib/riderCount";
import "./CyclistGroup.css";

/**
 * Mum, Isaac and Tarsha on a group ride, staggered one behind another. Position the group
 * like a single inline sprite: its box is one rider wide and ends at the tyres.
 * Shows as many riders as the rider toggle asks for, dropping from the back of the group.
 */
export default function CyclistGroup({ isMoving, direction }) {
  const riders = FORMATION.slice(0, useRiderCount());
  return (
    <div className="cyclist-group">
      {riders.map(({ rider, offset, lift, startTurn }, i) => (
        <div
          key={rider}
          className="cyclist-group-slot"
          style={{ "--offset": offset, "--lift": lift, zIndex: riders.length - i }}
        >
          <CyclistSprite rider={rider} isMoving={isMoving} direction={direction} startTurn={startTurn} inline />
        </div>
      ))}
    </div>
  );
}
