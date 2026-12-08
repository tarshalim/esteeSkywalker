import { useEffect, useRef } from "react";
import Lottie from "lottie-react";
import animationData from "../../assets/animations/Mum.json";
import RigRider from "./riders/RigRider";
import { SVG_RIDERS } from "./riders";
import "./CyclistSprite.css";

/** Mum's Lottie: speeds up/slows down with scroll activity and plays backwards for negative directions. */
function LottieRider({ isMoving, direction }) {
  const lottieRef = useRef(null);

  useEffect(() => {
    const anim = lottieRef.current;
    if (!anim) return;
    anim.setDirection(direction >= 0 ? 1 : -1);
    if (isMoving) {
      anim.setSpeed(1.4);
      anim.play();
    } else {
      anim.setSpeed(1);
      anim.pause();
    }
  }, [isMoving, direction]);

  return <Lottie lottieRef={lottieRef} animationData={animationData} loop autoplay className="cyclist-sprite-anim" />;
}

/**
 * Pedaling sprite that flips with direction. `rider` is "mum" (the Lottie) or one of the
 * SVG riders in ./riders; SVG riders are sized against Mum so the bikes match.
 */
export default function CyclistSprite({ isMoving, direction, inline = false, rider = "mum", startTurn }) {
  const svgRider = SVG_RIDERS[rider];
  return (
    <div
      className={`cyclist-sprite ${inline ? "is-inline" : ""} ${direction < 0 ? "is-reversed" : ""}`}
      style={svgRider ? { "--rider-scale": svgRider.scale } : undefined}
    >
      {svgRider ? (
        <RigRider rider={rider} isMoving={isMoving} direction={direction} startTurn={startTurn} />
      ) : (
        <LottieRider isMoving={isMoving} direction={direction} />
      )}
      <div className="cyclist-sprite-shadow" />
    </div>
  );
}
