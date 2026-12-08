import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import TripStories from "../../components/TripStories/TripStories";
import { getBlogs } from "../../lib/blogStore";
import { useAsync } from "../../hooks/useAsync";
import { useAuth } from "../../lib/auth";
import { NEW_TRIP_PATH } from "../../components/Nav/navItems";

/**
 * The Trips tab: every trip as a boarding pass, with the homepage's filters.
 * "Create New Trip" (accounts that can write) opens the globe in pin-drop
 * mode, as the Create menu's New trip does.
 */
export default function Trips() {
  const { data: blogs } = useAsync(getBlogs, [], []);
  const { canEdit } = useAuth();
  const navigate = useNavigate();
  const handleCreateTrip = useCallback(() => navigate(NEW_TRIP_PATH), [navigate]);

  return (
    <div className="min-h-dvh pt-[calc(var(--nav-bottom)+20px)] pb-12" style={{ background: "var(--bg)" }}>
      <TripStories blogs={blogs} onCreateTrip={canEdit ? handleCreateTrip : null} />
    </div>
  );
}
