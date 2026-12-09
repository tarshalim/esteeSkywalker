import { lazy, Suspense } from "react";
import { createBrowserRouter, Navigate, Route, RouterProvider, Routes, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ThemeProvider } from "./lib/theme";
import TopNav from "./components/TopNav/TopNav";
import BottomTabBar from "./components/BottomTabBar/BottomTabBar";
import { galleryRedirect, isEditorRoute } from "./components/Nav/navItems";
import { useScrollMemory } from "./lib/scrollMemory";
import { AuthProvider, RequireAdmin, RequireAuth } from "./lib/auth";
import { GlobePrefsProvider } from "./lib/globePrefs";
import { GlobeSessionProvider } from "./lib/globeSession";
import { TourProvider } from "./lib/tour";
import { SearchProvider } from "./lib/search";
import Tour from "./components/Tour/Tour";
import FlashToast from "./components/FlashToast/FlashToast";
import ErrorBoundary from "./components/ErrorBoundary/ErrorBoundary";
import RouteError from "./components/RouteError/RouteError";
import { GLOBE_PATH } from "./lib/routes";

// The editor gets its own dedicated header (title/cover/save actions), so the
// global nav and tab bar would just compete with it for the same screen space
// (isEditorRoute: whole-segment patterns, so a story whose slug starts with
// "new" isn't the editor).

// Each page is its own chunk, so a route only downloads what it renders. The
// globe (MapLibre, its own chunk) is loaded on demand by GlobeView on the
// globe pages, the editor's picker and Account; lottie only by the trail pages.
const Landing = lazy(() => import("./pages/Landing/Landing"));
const MyBlog = lazy(() => import("./pages/MyBlog/MyBlog"));
const BlogDetail = lazy(() => import("./pages/BlogDetail/BlogDetail"));
const BlogEditor = lazy(() => import("./pages/BlogEditor/EditorSwitch"));
const MapTab = lazy(() => import("./pages/MapTab/MapTab"));
const TripDetail = lazy(() => import("./pages/TripDetail/TripDetail"));
const Account = lazy(() => import("./pages/Account/Account"));
const Drafts = lazy(() => import("./pages/Drafts/Drafts"));
const Trips = lazy(() => import("./pages/Trips/Trips"));
const You = lazy(() => import("./pages/You/You"));
const Settings = lazy(() => import("./pages/Settings/Settings"));
const StoryConversion = lazy(() => import("./pages/StoryConversion/StoryConversion"));
const NotFound = lazy(() => import("./pages/NotFound/NotFound"));

// Holds the page's space while its chunk loads so the layout doesn't jump.
function RouteFallback() {
  return (
    <div style={{ minHeight: "100vh" }} aria-busy="true">
      <span className="sr-only">Loading…</span>
    </div>
  );
}

function PageTransition({ children }) {
  const { pathname } = useLocation();
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
    >
      {/* Without this, a render crash or a failed chunk load on any page
          unmounted the whole app to a blank screen, navbar included.
          resetKey: pages are keyed by path, so this only matters for a
          query or hash change on the same page. */}
      <ErrorBoundary resetKey={pathname} fallback={<RouteError />}>
        <Suspense fallback={<RouteFallback />}>{children}</Suspense>
      </ErrorBoundary>
    </motion.div>
  );
}

// The Gallery page became the globe's Grid: old /gallery links (and their
// search, trip, upload and photo params) land there.
function GalleryRedirect() {
  const { search } = useLocation();
  return <Navigate to={galleryRedirect(search)} replace />;
}

function AppShell() {
  const location = useLocation();
  const showGlobalNav = !isEditorRoute(location.pathname);
  useScrollMemory(location);
  // One page instance per path. Every editor save now leaves the editor, so
  // nothing swaps /blogs/new for /blogs/edit/:id in place any more; sharing one
  // editor instance across those routes only meant that moving from one post
  // to another (or to /blogs/new) kept the previous post loaded. A query or
  // hash change on the same path still keeps the page mounted.
  const transitionKey = location.pathname;

  return (
    <>
      {showGlobalNav && <TopNav />}
      {/* Isolated stacking context: page layers stay under the nav; dialogs
          that must cover it portal to <body> (see --z-* in index.css). */}
      <main className="app-main">
        <AnimatePresence mode="wait">
          <Routes location={location} key={transitionKey}>
            <Route path="/" element={<PageTransition><Landing /></PageTransition>} />
            <Route path="/gallery" element={<GalleryRedirect />} />
            <Route path="/trips" element={<PageTransition><Trips /></PageTransition>} />
            <Route path="/you" element={<PageTransition><You /></PageTransition>} />
            <Route path="/blogs" element={<PageTransition><MyBlog /></PageTransition>} />
            <Route path="/blogs/drafts" element={<RequireAuth><PageTransition><Drafts /></PageTransition></RequireAuth>} />
            <Route path="/blogs/new" element={<RequireAuth><PageTransition><BlogEditor /></PageTransition></RequireAuth>} />
            <Route path="/blogs/edit/:id" element={<RequireAuth><PageTransition><BlogEditor /></PageTransition></RequireAuth>} />
            <Route path="/blogs/:id" element={<PageTransition><BlogDetail /></PageTransition>} />
            <Route path="/trips/:id" element={<PageTransition><TripDetail /></PageTransition>} />
            <Route path={GLOBE_PATH} element={<PageTransition><MapTab /></PageTransition>} />
            <Route path="/maps" element={<Navigate to={GLOBE_PATH} replace />} />
            <Route path="/account" element={<PageTransition><Account /></PageTransition>} />
            <Route
              path="/settings"
              element={<PageTransition><RequireAdmin fallback={<NotFound />}><Settings /></RequireAdmin></PageTransition>}
            />
            <Route
              path="/settings/story-conversion"
              element={<PageTransition><RequireAdmin fallback={<NotFound />}><StoryConversion /></RequireAdmin></PageTransition>}
            />
            <Route path="*" element={<PageTransition><NotFound /></PageTransition>} />
          </Routes>
        </AnimatePresence>
      </main>
      {showGlobalNav && <BottomTabBar />}
      <Tour />
      <FlashToast />
    </>
  );
}

// A data router, so the editor can hold any navigation (browser Back, the
// tour, a <Link>) for its unsaved-changes dialog with useBlocker, which a
// plain <BrowserRouter> doesn't support. One catch-all route renders the
// app's own <Routes>, so the route table above stays as it is.
const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <TourProvider>
        <SearchProvider>
          <AppShell />
        </SearchProvider>
      </TourProvider>
    ),
    // Pages have their own boundary in PageTransition; this catches the shell.
    errorElement: <RouteError />,
  },
]);

const App = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <GlobePrefsProvider>
          <GlobeSessionProvider>
            <RouterProvider router={router} />
          </GlobeSessionProvider>
        </GlobePrefsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
