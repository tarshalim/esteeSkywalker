import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import GlobeExplorer from "../../components/GlobeExplorer/GlobeExplorer";
import { useAuth } from "../../lib/auth";

/**
 * /globe. `?new=trip` (the Create menu's New trip, the Trips page's "Create
 * New Trip") turns pin-drop mode on with the dropped pin starting a trip,
 * once the session says this account may create one; the param is then
 * dropped so a reload doesn't start over.
 */
export default function MapTab() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { canEdit } = useAuth();
  const [newTripSignal, setNewTripSignal] = useState(0);
  const wantsNewTrip = params.get("new") === "trip";

  useEffect(() => {
    if (!wantsNewTrip || !canEdit) return;
    setNewTripSignal((n) => n + 1);
    navigate({ search: "" }, { replace: true });
  }, [wantsNewTrip, canEdit, navigate]);

  return <GlobeExplorer variant="standalone" newTripSignal={newTripSignal} />;
}
