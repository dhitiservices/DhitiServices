import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LazyMotion, MotionConfig, domAnimation, m as motion } from "framer-motion";
import { ToastProvider, useToast } from "./components/Toast.jsx";
import { IdleLock } from "./components/IdleLock.jsx";
import { Sidebar, TabBar, TopBar, OfflineBanner, NAV, isActive } from "./components/Shell.jsx";
import { ErrorBoundary } from "./components/ErrorBoundary.jsx";
import { CloudOff, RotateCw, LogOut } from "lucide-react";
import { AppMark, Button, cx } from "./components/ui.jsx";
import { DataProvider, useData } from "./lib/store.jsx";
import { setMediaBackend } from "./lib/media.js";
import { useHotkeys } from "./lib/hotkeys.js";
import { useLocation, match, navigate } from "./lib/router.jsx";
import { demoRequested, setDemo } from "./lib/config.js";
import { page } from "./lib/motion.js";
import { Login } from "./pages/Auth.jsx";
import { AuthContext } from "./lib/auth.js";
import {
  staleReason, markActive, lastActive, clearActivity, clearPending, REASON_TEXT, urlErrorText,
} from "./lib/session.js";
import Overview from "./pages/Overview.jsx";
import { retryable, retryFailedPages, reloadOnStaleChunks } from "./lib/lazy.js";

// v7 (DESIGN-V7 5.3): Review carries marked, dompurify and the viewers, and the palette is only needed on demand, so
// both load lazily. They are prefetched once the app is idle, and Review again the moment a pointer or focus reaches a
// link to it, so "Review now" still opens at once.
const loadReview = () => import("./pages/Review.jsx");
const loadPalette = () => import("./components/CommandPalette.jsx");
// retryable (lib/lazy.js): a page whose chunk failed is imported again when its error boundary resets.
const Review = retryable(loadReview);
const CommandPalette = retryable(() => loadPalette().then((x) => ({ default: x.CommandPalette })));

const Calendar = retryable(() => import("./pages/Calendar.jsx"));
const Research = retryable(() => import("./pages/Research.jsx"));
const Ready = retryable(() => import("./pages/Ready.jsx"));
const Published = retryable(() => import("./pages/Published.jsx"));
const Library = retryable(() => import("./pages/Library.jsx"));
const Settings = retryable(() => import("./pages/Settings.jsx"));
const Lessons = retryable(() => import("./pages/Lessons.jsx"));
const Leads = retryable(() => import("./pages/Leads.jsx"));
const Website = retryable(() => import("./pages/Website.jsx"));
const Team = retryable(() => import("./pages/Team.jsx"));
const Market = retryable(() => import("./pages/Market.jsx"));
const Content = retryable(() => import("./pages/Content.jsx"));
const Growth = retryable(() => import("./pages/Growth.jsx"));
const Reports = retryable(() => import("./pages/Reports.jsx"));
if (typeof window !== "undefined") reloadOnStaleChunks();

/* global __DEMO__ */
// The Supabase client is its own chunk, so a demo opened on a phone never downloads it (60 KB gzip). A production
// build preloads it from index.html (vite.config.js), so the real app pays no extra round trip.
async function makeBackend() {
  if (__DEMO__ && demoRequested()) {
    const { createDemoBackend } = await import("./demo/backend.js");
    return createDemoBackend();
  }
  const { createSupabaseBackend } = await import("./lib/backend.js");
  return createSupabaseBackend();
}

export default function App() {
  return (
    // LazyMotion + m (imported as `motion` in every file) instead of the full motion component; strict throws if a
    // full `motion.*` component ever slips back in. domAnimation (no layout engine, no drag) is 12 KB gzip lighter
    // than domMax: the gliding pills (components/Glide.jsx) and the sheet and carousel drags (lib/drag.js) are
    // hand-written. A `layout` prop left on a page is inert (items reflow without the morph).
    // The ambient backdrop is one fixed, static layer behind everything (DESIGN-V7 2.7).
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className="ambient" aria-hidden />
        <ToastProvider>
          <Root />
        </ToastProvider>
      </MotionConfig>
    </LazyMotion>
  );
}

/** Waits (max 300 ms) for Inter where the system face is not SF Pro; on Apple devices it resolves at once. */
function fontsReady(timeout = 300) {
  if (!document.fonts?.load || /Mac|iPhone|iPad/.test(navigator.platform || "")) return Promise.resolve();
  const load = Promise.all(['400 15px "Inter Variable"', '600 15px "Inter Variable"'].map((f) => document.fonts.load(f))).catch(() => {});
  return Promise.race([load, new Promise((r) => setTimeout(r, timeout))]);
}

function Splash({ error, onRetry, onSignOut }) {
  return (
    <div className="relative isolate flex min-h-dvh flex-col items-center justify-center overflow-hidden px-6" aria-busy={!error} aria-live="polite">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.24 }} className="relative">
        <AppMark size={64} className="relative" elevated />
      </motion.div>
      {error ? (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="card relative mt-8 max-w-[360px] px-6 py-6 text-center">
          <div className="text-title-3 font-semibold text-ink">Couldn't reach Studio</div>
          <p className="mt-1 text-footnote text-ink-mute">Check your internet. Nothing shows until we know it's you.</p>
          <div className="mt-5 flex justify-center gap-2">
            <Button variant="secondary" onClick={onSignOut}>Sign out</Button>
            <Button variant="primary" onClick={onRetry}>Try again</Button>
          </div>
        </motion.div>
      ) : (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5, duration: 0.24 }} className="relative mt-9 h-[3px] w-28 overflow-hidden rounded-full bg-fill">
          <div className="progress-indeterminate h-full w-1/3 rounded-full bg-ink/60" />
        </motion.div>
      )}
      <span className="sr-only">{error ? "Connection problem" : "Checking your access"}</span>
    </div>
  );
}

/**
 * The gate. Nothing of the app renders until a session exists AND public.is_allowlisted() said yes.
 * states: boot (splash) | signed_out (login) | verifying (login, busy) | checking (splash) | error (splash + retry) | ready
 */
function Root() {
  const [backend, setBackend] = useState(null);
  const [auth, setAuth] = useState({ state: "boot", user: null, notice: null });
  const current = useRef(null); // user id whose access was checked (token refreshes for the same person are ignored)
  const toast = useToast();

  useEffect(() => {
    let alive = true;
    Promise.all([makeBackend(), fontsReady()]).then(([b]) => { if (alive) { setMediaBackend(b); setBackend(b); } });
    return () => { alive = false; };
  }, []);

  const endSession = useCallback(async (reason, scope = "local") => {
    current.current = null;
    clearActivity();
    clearPending();
    setAuth({ state: "signed_out", user: null, notice: REASON_TEXT[reason] || null });
    try { await backend?.auth.signOut(scope); }
    catch {
      if (scope === "global") toast({ tone: "danger", title: "Couldn't reach every device", description: "This browser is signed out. Sign in and try again when you're online to end the other sessions." });
    }
  }, [backend, toast]);

  const check = useCallback(async (session) => {
    const stale = staleReason();
    if (stale) return endSession(stale);
    setAuth((a) => ({ ...a, state: a.state === "signed_out" || a.state === "verifying" ? "verifying" : "checking", user: session.user }));
    try {
      const ok = await backend.auth.isAllowlisted();
      if (!ok) return endSession("denied");
      if (!lastActive()) markActive();
      clearPending();
      setAuth({ state: "ready", user: session.user, notice: null });
    } catch {
      setAuth({ state: "error", user: session.user, notice: null });
    }
  }, [backend, endSession]);

  useEffect(() => {
    if (!backend) return;
    let alive = true;
    const handle = (session) => {
      if (!alive) return;
      if (!session) {
        current.current = null;
        setAuth((a) => (a.state === "signed_out" ? a : { state: "signed_out", user: null, notice: null }));
        return;
      }
      const id = session.user?.id || null;
      if (id && id === current.current) return;
      current.current = id;
      check(session);
    };
    backend.auth.getSession().then((s) => {
      if (!alive) return;
      const urlError = backend.auth.takeUrlError?.();
      if (!s) {
        setAuth({ state: "signed_out", user: null, notice: urlError ? urlErrorText(urlError.code, urlError.description) : null });
        return;
      }
      handle(s);
    });
    const off = backend.auth.onChange((s) => handle(s));
    return () => { alive = false; off?.(); };
  }, [backend, check]);

  const signOut = useCallback((scope = "local") => endSession(scope === "global" ? "global" : null, scope), [endSession]);
  const authValue = useMemo(() => ({ user: auth.user, signOut, demo: backend?.kind === "demo", setPassword: backend?.auth?.setPassword }), [auth.user, signOut, backend]);

  const enterDemo = useCallback(() => {
    setDemo(true);
    window.location.assign("/?demo=1");
  }, []);
  const leaveDemo = useCallback(() => {
    setDemo(false);
    window.location.assign("/?demo=0");
  }, []);

  if (!backend || auth.state === "boot" || auth.state === "checking") return <Splash />;
  if (auth.state === "error") return <Splash error onRetry={() => { current.current = null; backend.auth.getSession().then((s) => (s ? check(s) : endSession(null))); }} onSignOut={() => endSession(null)} />;
  if (auth.state === "signed_out" || auth.state === "verifying") {
    return <Login backend={backend} notice={auth.notice} verifying={auth.state === "verifying"} onDemo={enterDemo} onLeaveDemo={backend.kind === "demo" ? leaveDemo : null} />;
  }

  return (
    <AuthContext.Provider value={authValue}>
      <DataProvider backend={backend} user={auth.user}>
        <Shell onSignOut={() => signOut()} demo={backend.kind === "demo"} />
        <IdleLock onExpire={(reason) => endSession(reason)} />
      </DataProvider>
    </AuthContext.Provider>
  );
}

const ROUTES = [
  { path: "/", el: () => <Overview /> },
  { path: "/review", el: () => <Review /> },
  { path: "/review/:id", el: (p) => <Review id={p.id} /> },
  { path: "/calendar", el: () => <Calendar /> },
  { path: "/content", el: () => <Content /> },
  { path: "/content/:id", el: (p) => <Content id={p.id} /> },
  { path: "/growth", el: () => <Growth /> },
  { path: "/research", el: () => <Research /> },
  { path: "/research/:id", el: (p) => <Research id={p.id} /> },
  { path: "/ready", el: () => <Ready /> },
  { path: "/published", el: () => <Published /> },
  { path: "/published/:id", el: (p) => <Review id={p.id} live /> },
  { path: "/library", el: () => <Library /> },
  { path: "/lessons", el: () => <Lessons /> },
  { path: "/leads", el: () => <Leads /> },
  { path: "/leads/:id", el: (p) => <Leads id={p.id} /> },
  { path: "/website", el: () => <Website /> },
  { path: "/market", el: () => <Market /> },
  { path: "/reports", el: () => <Reports /> },
  { path: "/team", el: () => <Team /> },
  { path: "/team/:id", el: (p) => <Team id={p.id} /> },
  { path: "/settings", el: () => <Settings /> },
];

function PageFallback() {
  return (
    <div className="page">
      <div className="skeleton mb-10 h-10 w-64 lg:h-[50px]" />
      <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-40 rounded-card" />)}</div>
    </div>
  );
}

/**
 * The first data load failed: say so plainly. Never show empty states ("all caught up", zero counts) for data that
 * was never loaded.
 */
function LoadError({ error, onRetry, onSignOut }) {
  const [busy, setBusy] = useState(false);
  const retry = async () => { setBusy(true); try { await onRetry(); } finally { setBusy(false); } };
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  return (
    <div className="flex min-h-[calc(100dvh-140px)] items-center justify-center px-4 py-10 lg:min-h-dvh" role="alert" aria-live="assertive" data-testid="load-error">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] }} className="card w-full max-w-[440px] p-7 text-center sm:p-8">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-sheet bg-warn-tint text-warn">
          <CloudOff className="h-6 w-6" strokeWidth={1.75} />
        </span>
        <h1 className="mt-5 text-title-2 font-semibold text-ink">Couldn't load your work</h1>
        <p className="mt-2 text-body text-ink-mute">
          {offline ? "You're offline. Connect to the internet, then try again." : "Nothing came through, so we show nothing instead of an empty page. Your work is safe."}
        </p>
        {error?.message && (
          <p className="tnum mx-auto mt-4 max-w-full break-words rounded-control bg-fill px-3.5 py-2.5 text-left text-footnote text-ink-soft">
            <span className="font-semibold text-ink">Details: </span>{error.message}
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
          <Button variant="secondary" icon={LogOut} onClick={onSignOut}>Sign out</Button>
          <Button variant="primary" icon={RotateCw} onClick={retry} loading={busy} disabled={busy}>{busy ? "Trying again…" : "Try again"}</Button>
        </div>
      </motion.div>
    </div>
  );
}

/** UI-SPEC E.17: demo builds only, a quiet strip at the very top. */
function DemoStrip() {
  // Full-height screens (the desktop Review) subtract the strip, so the document never scrolls under it.
  useEffect(() => {
    document.documentElement.style.setProperty("--strip-h", "28px");
    return () => document.documentElement.style.removeProperty("--strip-h");
  }, []);
  return (
    // 28 px on every screen (UI-SPEC E.17), so Today's main button stays on the first phone screen; the link keeps a
    // 44 px hit area.
    <div className="glass-solid hairline-b relative z-[31] flex h-7 items-center justify-center gap-2 px-4 text-caption font-medium text-ink-soft">
      <span>Sample data. Nothing here is real.</span>
      <button type="button" onClick={() => { setDemo(false); window.location.assign("/?demo=0"); }} className="hit-below flex h-7 items-center px-1 font-semibold text-ink underline underline-offset-2">Leave demo</button>
    </div>
  );
}

function Shell({ onSignOut, demo }) {
  const { pathname } = useLocation();
  const [palette, setPalette] = useState(false);
  // The palette module mounts on first open and stays mounted (its close animation needs it).
  const [paletteUsed, setPaletteUsed] = useState(false);
  useEffect(() => { if (palette) setPaletteUsed(true); }, [palette]);
  const data = useData();
  const toast = useToast();
  // The palette chunk failed (offline, or an old tab after a deploy): the app stays, a toast says so, and the next
  // open imports it again (critique v7 perf #1).
  const paletteFailed = useCallback(() => {
    setPalette(false);
    setPaletteUsed(false);
    retryFailedPages();
    toast({ tone: "warn", title: "Search couldn't open", description: "Check your internet and try again." });
  }, [toast]);

  useEffect(() => {
    // Idle prefetch of the two biggest lazy chunks, skipped when the phone asks to save data or the link is 2G.
    const c = navigator.connection;
    if (c?.saveData || /2g/.test(c?.effectiveType || "")) return undefined;
    const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 1200));
    const cancel = window.cancelIdleCallback || clearTimeout;
    const id = idle(() => { loadReview().catch(() => {}); loadPalette().catch(() => {}); });
    const warm = (e) => { if (e.target?.closest?.('a[href^="/review"]')) loadReview().catch(() => {}); };
    document.addEventListener("pointerover", warm, { passive: true });
    document.addEventListener("focusin", warm);
    return () => { cancel(id); document.removeEventListener("pointerover", warm); document.removeEventListener("focusin", warm); };
  }, []);

  useHotkeys({
    "mod+k": () => setPalette((v) => !v),
    "/": () => setPalette(true),
  });

  const route = useMemo(() => {
    for (const r of ROUTES) {
      const p = match(r.path, pathname);
      if (p) return { r, p };
    }
    return null;
  }, [pathname]);

  useEffect(() => {
    if (!route) navigate("/", { replace: true });
  }, [route]);

  const section = "/" + (pathname.split("/")[1] || "");
  // New section: start at the top, unless the URL targets an anchor (for example /settings#runs), which the page
  // scrolls to itself.
  useEffect(() => { if (!window.location.hash) window.scrollTo({ top: 0 }); }, [section]);

  const title = NAV.find((n) => isActive(n.to, pathname))?.label || "Studio";
  // Desktop Review and the Live viewer fill the window exactly (no page padding below them).
  const fullHeight = section === "/review" || /^\/published\/[^/]+/.test(pathname);
  // The one needs-you number (UI-SPEC principle 2) in the window title.
  const needs = data.status === "ready" ? data.needsYou : 0;
  useEffect(() => {
    document.title = `${needs ? `(${needs}) ` : ""}${title} · Dhiti Studio`;
  }, [title, needs]);

  return (
    <div className="relative flex min-h-dvh">
      <Sidebar onSearch={() => setPalette(true)} onSignOut={onSignOut} demo={demo} />
      <div className="relative min-w-0 flex-1">
        {demo && <DemoStrip />}
        <TopBar title={title} onSearch={() => setPalette(true)} desktop={!fullHeight} />
        <OfflineBanner />
        <main className={cx("pb-[var(--tabbar-space)]", fullHeight ? "lg:pb-0" : "lg:pb-14")}>
          {/* Enter-only page transition: a keyed remount fades/slides the new page in. No exit wait, so a
              slow or interrupted exit can never leave the screen blank. */}
          <motion.div key={section} variants={page} initial="initial" animate="animate">
            <ErrorBoundary resetKey={pathname} onReset={retryFailedPages}>
              {data.status === "error" ? (
                <LoadError error={data.error} onRetry={data.actions.reload} onSignOut={onSignOut} />
              ) : (
                <Suspense fallback={<PageFallback />}>{route ? route.r.el(route.p) : null}</Suspense>
              )}
            </ErrorBoundary>
          </motion.div>
        </main>
      </div>
      <TabBar onSignOut={onSignOut} demo={demo} />
      {paletteUsed && (
        <ErrorBoundary quiet onError={paletteFailed}>
          <Suspense fallback={null}><CommandPalette open={palette} onClose={() => setPalette(false)} /></Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}
