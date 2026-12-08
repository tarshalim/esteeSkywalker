import { useState } from "react";
import { countryCodeToFlagEmoji } from "../../lib/countries";
import "./CountryFlags.css";

/** At most this many flags show; the rest fold into "+N". */
const MAX_FLAGS = 4;

const regionNames = typeof Intl !== "undefined" && Intl.DisplayNames ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
const countryName = (code) => {
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
};

/**
 * One crisp SVG flag. Windows has no flag emoji (it shows the two letters),
 * so this loads the flag image and only falls back to the emoji if that fails.
 */
function Flag({ code }) {
  const [broken, setBroken] = useState(false);
  const name = countryName(code);
  if (broken) {
    return (
      <span className="country-flag country-flag--emoji" role="img" aria-label={name} title={name}>
        {countryCodeToFlagEmoji(code)}
      </span>
    );
  }
  return (
    <img
      className="country-flag"
      src={`https://flagcdn.com/${code.toLowerCase()}.svg`}
      alt={name}
      title={name}
      loading="lazy"
      draggable={false}
      onError={() => setBroken(true)}
    />
  );
}

/**
 * The flags of every country a trip went to, side by side.
 * @param {{ codes: string[], className?: string }} props - upper-case ISO codes
 */
export default function CountryFlags({ codes, className = "" }) {
  if (!codes?.length) return null;
  const shown = codes.slice(0, MAX_FLAGS);
  const extra = codes.length - shown.length;
  return (
    <span className={`country-flags ${className}`.trim()}>
      {shown.map((code) => (
        <Flag key={code} code={code} />
      ))}
      {extra > 0 && (
        <span className="country-flags-more" title={codes.slice(MAX_FLAGS).map(countryName).join(", ")}>
          +{extra}
        </span>
      )}
    </span>
  );
}
