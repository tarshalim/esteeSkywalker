import { Globe } from "lucide-react";
import { flagUrl } from "../../lib/flags";
import "./CountryFlag.css";

/**
 * A small round flag, or a neutral globe when the country has no flag.
 * Decorative: the country name is always given in text next to it.
 *
 * @param {{ code?: string, size?: number, className?: string }} props
 */
export default function CountryFlag({ code, size = 16, className = "" }) {
  const src = flagUrl(code);
  const style = { width: size, height: size };
  if (!src) {
    return (
      <span className={`country-flag-round country-flag-round--none ${className}`.trim()} style={style} aria-hidden="true">
        <Globe size={Math.round(size * 0.8)} strokeWidth={2} />
      </span>
    );
  }
  return (
    <img
      className={`country-flag-round ${className}`.trim()}
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      style={style}
      draggable={false}
    />
  );
}
