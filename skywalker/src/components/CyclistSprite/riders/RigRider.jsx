import { useEffect, useId, useMemo, useRef } from "react";
import { MOVING_SPEED, PEDAL_PERIOD_S, poseLeg, prepareLeg } from "./pedalRig";
import { SVG_RIDERS } from "./index";

const TURN_PER_SECOND = (2 * Math.PI * MOVING_SPEED) / PEDAL_PERIOD_S;

/**
 * An SVG rider whose legs are posed every frame by the pedal rig. Like Mum's Lottie it pedals
 * while `isMoving`, holds its pose when stopped, and pedals backwards for negative directions.
 */
export default function RigRider({ rider, isMoving, direction, startTurn = 0 }) {
  const def = SVG_RIDERS[rider];
  // SVG ids are document-wide, so each instance gets its own mask/clip ids.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const markup = useMemo(() => ({ __html: def.svg.replaceAll("__ID__", `${uid}-`) }), [def, uid]);
  const legs = useMemo(() => Object.entries(def.legs).map(([side, leg]) => ({ side, leg: prepareLeg(leg) })), [def]);
  const hostRef = useRef(null);
  const turnRef = useRef(startTurn);

  useEffect(() => {
    const host = hostRef.current;
    const parts = legs.map(({ side, leg }) => ({
      leg,
      thigh: host.querySelector(`[data-part="${side}-thigh"]`),
      shin: host.querySelector(`[data-part="${side}-shin"]`),
    }));
    const pose = () => {
      for (const { leg, thigh, shin } of parts) {
        const p = poseLeg(leg, turnRef.current);
        thigh.setAttribute("transform", p.thigh);
        shin.setAttribute("transform", p.shin);
      }
    };
    pose();
    if (!isMoving) return undefined;

    const sign = direction >= 0 ? 1 : -1;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      // Cap the step so a backgrounded tab doesn't jump the cranks on return.
      turnRef.current += sign * TURN_PER_SECOND * Math.min((now - last) / 1000, 0.1);
      last = now;
      pose();
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [legs, markup, isMoving, direction]);

  return <div ref={hostRef} className="cyclist-sprite-svg" dangerouslySetInnerHTML={markup} />;
}
