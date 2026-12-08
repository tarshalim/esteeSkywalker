import { LogOut } from "lucide-react";
import { DANGER_ROW_STYLE, MENU_ROW } from "./menus";

/** Sign out, with the error inline if it fails (useSignOut). */
export default function SignOutRow({ signOut, role }) {
  return (
    <>
      <button
        type="button"
        role={role}
        onClick={signOut.run}
        disabled={signOut.pending}
        className={MENU_ROW}
        style={DANGER_ROW_STYLE}
      >
        <LogOut size={18} strokeWidth={2.25} aria-hidden="true" />
        {signOut.pending ? "Signing out…" : "Sign out"}
      </button>
      {signOut.error && (
        <p role="alert" className="px-3 pt-1 pb-1.5 text-xs" style={DANGER_ROW_STYLE}>
          Couldn&apos;t sign out: {signOut.error}
        </p>
      )}
    </>
  );
}
