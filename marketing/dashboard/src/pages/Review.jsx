import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import {
  Check, MessageSquareWarning, X, ChevronLeft, MoreHorizontal, Rocket, Pencil, Undo2, ExternalLink,
  Inbox, AlertTriangle, Send, RotateCcw, Mic, Linkedin, FileText, Info, Trash2, Download, Link2, CalendarClock,
  UploadCloud, PanelRight, Search,
} from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate, useLocation } from "../lib/router.jsx";
import { useHotkeys } from "../lib/hotkeys.js";
import { TYPE_META, ITEM_STATUS, byType, itemTitle, blogUrl, pieceTitle, searchConsoleUrl } from "../lib/model.js";
import { useNeeds } from "../lib/needs.js";
import { fixesState, linkedInState, notRunning, publishState, writingState } from "../lib/truth.js";
import { formatDate, formatTime, dateOnly } from "../lib/format.js";
import { publishBlock } from "../lib/lifecycle.js";
import { ARTICLES, ARTICLES_AT } from "../lib/articles.js";
import { defaultBlogSlot } from "../lib/slots.js";
import { softSpring } from "../lib/motion.js";
import { Button, IconButton, Segmented, StatusChip, Skeleton, EmptyState, Kbd, Chip, cx } from "../components/ui.jsx";
import { AgentAvatar } from "../components/Agent.jsx";
import { AGENT_BY_KEY } from "../lib/agents-registry.js";
import { Menu } from "../components/Menu.jsx";
import { Confirm } from "../components/Sheet.jsx";
import { ItemThumb } from "../components/ItemBits.jsx";
import { ApproveSheet, ChangesSheet, PostedSheet } from "../components/ReviewSheets.jsx";
import { BlogArticle, BlogMeta, reviewing, blogVerdict } from "../components/viewers/BlogViewer.jsx";
import { CarouselStage, CarouselMeta } from "../components/viewers/CarouselViewer.jsx";
import { GraphicStage, GraphicMeta, useGraphicVariant } from "../components/viewers/GraphicViewer.jsx";
import {
  VideoStage, VideoMeta, voiceoverState, voiceoverChip, requestVoiceoverUpload, requestVoiceoverSend, useVoiceStage, VO_SENT_EVENT, videoAssets,
} from "../components/viewers/VideoViewer.jsx";
import { MetaSection } from "../components/viewers/Meta.jsx";
import { openSafe } from "../lib/safe.js";
import { useToast } from "../components/Toast.jsx";
import { claimSummary, factsClear } from "../lib/claims.js";
import { beforeApprove } from "../lib/approval.js";
import { autoPostOf, autoPostWords } from "../lib/linkedin.js";
import { canRemoveMedia } from "../lib/learning.js";
import { downloadPath, downloadName, copyText } from "../lib/media.js";
import { FreeSpaceCard, MediaRemovedStage, SaveDeleteSheet } from "../components/RemoveMedia.jsx";

// For you holds what the owner can act on now: pieces to read and reels that need the voice. In progress is what
// Studio is working on: pieces sent back, pieces being made, a reel getting the owner's voice, and anything that went
// wrong (each with its own chip, critique 2 #3). Done includes approved and live.
const rendering = (i, jobs) => i.status === "awaiting_voiceover" && voiceoverState(i, jobs).state === "rendering";
// v6: pieces of a paused format (settings.formats_paused) are left out of For you and In progress, so they never nag;
// Done and All still list them.
const live = (i, paused) => !paused?.has(i.type);
const FILTERS = {
  review: { label: "For you", test: (i, jobs, paused) => live(i, paused) && (i.status === "pending_review" || (i.status === "awaiting_voiceover" && !rendering(i, jobs))) },
  changes: { label: "In progress", sub: "Sent back, being made, or something went wrong.", test: (i, jobs, paused) => live(i, paused) && (i.status === "changes_requested" || i.status === "generating" || i.status === "failed" || rendering(i, jobs)) },
  done: { label: "Done", test: (i) => i.status === "approved" || i.status === "published" },
  all: { label: "All", test: (i) => i.status !== "rejected" },
};
const ALIAS = { voice: "review", approved: "done" };
const q = (f) => (f === "review" ? "" : `?filter=${f}`);

function useIsDesktop(qy = "(min-width: 1024px)") {
  const [m, setM] = useState(() => window.matchMedia(qy).matches);
  useEffect(() => {
    const mq = window.matchMedia(qy);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [qy]);
  return m;
}

/** Horizontal swipe on a bar (phone): left = next, right = previous. */
function useSwipe(onStep) {
  const start = useRef(null);
  return {
    onTouchStart: (e) => { const t = e.touches[0]; start.current = { x: t.clientX, y: t.clientY }; },
    onTouchEnd: (e) => {
      const s0 = start.current;
      start.current = null;
      if (!s0) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s0.x;
      if (Math.abs(dx) > 64 && Math.abs(dx) > 2 * Math.abs(t.clientY - s0.y)) onStep(dx < 0 ? 1 : -1);
    },
  };
}

/**
 * Review (the queue and the viewer). `live`: a Live item opened from the Live page, shown in a Live viewer (back to
 * Live, no queue and no counter, Live stays selected; critique 2 #9).
 */
export default function Review({ id, live: liveMode = false }) {
  const d = useData();
  const { search } = useLocation();
  const desktop = useIsDesktop();
  const [filter, setFilterState] = useState(() => {
    const f = search.get("filter");
    return FILTERS[ALIAS[f] || f] ? ALIAS[f] || f : "review";
  });
  const setFilter = (f) => { setFilterState(f); navigate(`/review${id ? `/${id}` : ""}${q(f)}`, { replace: true }); };
  // A link that names another filter while Review is open (Today rows, Live, search) switches to it.
  const urlFilter = search.get("filter");
  useEffect(() => {
    const f = ALIAS[urlFilter] || urlFilter;
    if (f && FILTERS[f] && f !== filter) setFilterState(f);
  }, [urlFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => Object.fromEntries(Object.entries(FILTERS).map(([k, f]) => [k, d.items.filter((i) => f.test(i, d.jobs, d.paused)).length])), [d.items, d.jobs, d.paused]);

  const groups = useMemo(() => {
    const test = FILTERS[filter].test;
    const map = new Map();
    for (const it of d.items.filter((i) => test(i, d.jobs, d.paused))) {
      const key = it.topic_id || "none";
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(it);
    }
    return [...map.entries()]
      .map(([key, items]) => {
        const topic = d.topicById.get(key);
        return { topic, key, items: items.sort(byType), when: groupDate(d.items, topic) };
      })
      // In date order (critique 1 #18): the day the blog went live, else the day it goes live, else the planned day.
      .sort((a, b) => String(a.when || "9").localeCompare(String(b.when || "9")));
  }, [d.items, d.jobs, d.topicById, d.paused, filter]);
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  // Phone: a date header is see-through over the ambient wash until it sticks under the bar, then it takes the bar's
  // glass, so no opaque band cuts the background (critique v7 #15). One rAF-throttled read per scroll frame.
  useEffect(() => {
    if (desktop) return undefined;
    let raf = 0;
    const run = () => {
      raf = 0;
      const bar = document.querySelector("[data-topbar]")?.getBoundingClientRect().bottom ?? 44;
      const hs = [...document.querySelectorAll("[data-testid=group-header]")];
      const stuck = hs.map((h) => { const r = h.getBoundingClientRect(); return window.scrollY > 0 && r.top <= bar + 1 && r.bottom > bar; });
      // The bar's own classes (glass material + hairline), so this costs no CSS of its own.
      hs.forEach((h, i) => { h.classList.toggle("glass", stuck[i]); h.classList.toggle("shadow-bar", stuck[i]); });
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(run); };
    run();
    window.addEventListener("scroll", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, [desktop, groups]);
  // The viewer counts from where this visit started ("2 of 6"), so the number moves forward as pieces are done
  // (critique 1 #9). Pieces that leave the list keep their place; new ones are added at the end.
  const session = useRef({ filter: null, ids: [] });
  if (session.current.filter !== filter) session.current = { filter, ids: [] };
  for (const x of flat) if (!session.current.ids.includes(x.id)) session.current.ids.push(x.id);

  const sel = id ? d.itemById.get(id) : null;
  const [done, setDone] = useState(false); // the queue emptied after an action: show the done screen

  // Desktop: always show something in the viewer.
  useEffect(() => {
    if (d.status !== "ready" || !desktop) return;
    const wanted = ALIAS[urlFilter] || urlFilter;
    if (wanted && FILTERS[wanted] && wanted !== filter) return; // the filter from the link applies first, then this runs again
    if (!id && flat[0] && !done) navigate(`/review/${flat[0].id}${search.toString() ? `?${search}` : ""}`, { replace: true });
  }, [id, flat, desktop, d.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (id) setDone(false); }, [id]);

  const open = (item) => navigate(`/review/${item.id}${q(filter)}`);
  const step = (dir) => {
    if (liveMode || !flat.length) return;
    const i = flat.findIndex((x) => x.id === sel?.id);
    const next = flat[i === -1 ? 0 : Math.max(0, Math.min(flat.length - 1, i + dir))];
    if (next && next.id !== sel?.id) navigate(`/review/${next.id}${q(filter)}`, { replace: true });
  };
  /** The next thing that still needs the owner (skips the item itself and anything approved with it). */
  const nextAfter = (item, skip = []) => {
    const i = flat.findIndex((x) => x.id === item.id);
    const gone = new Set([item.id, ...skip]);
    const ok = (x) => x && !gone.has(x.id) && FILTERS.review.test(x, d.jobs, d.paused);
    return flat.slice(i + 1).find(ok) || flat.slice(0, Math.max(0, i)).reverse().find(ok) || null;
  };

  // Sheets
  const [approveOpen, setApproveOpen] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  const [postedOpen, setPostedOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [insteadOpen, setInsteadOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState(false); // desktop below 1600 px: the Details panel slides in
  useEffect(() => setEditing(false), [id]);
  const sheetsOpen = approveOpen || changesOpen || postedOpen || publishOpen || mediaOpen || insteadOpen;

  /** After an action: the next item that needs the owner, or the done screen when that was the last one. */
  const advanceFrom = (item, nextStatus, skip = []) => {
    if (liveMode || FILTERS[filter].test({ ...item, status: nextStatus }, d.jobs, d.paused)) return;
    const n = nextAfter(item, skip);
    if (n) navigate(`/review/${n.id}${q(filter)}`, { replace: true });
    else { setDone(filter === "review"); navigate(`/review${q(filter)}`, { replace: true }); }
  };

  const toast = useToast();
  const why = (item, verb) => {
    const stop = blockOf(item);
    if (verb === "approve" && stop) return toast({ tone: "neutral", title: stop.short, description: stop.words, duration: 5000 });
    const checks = item.type === "blog" && item.status === "pending_review" ? blogVerdict(item.body || {}) : null;
    if (verb === "approve" && checks && !checks.passed) return toast({ tone: "neutral", title: "Fix the website check first", description: checks.messages[0], duration: 3200 });
    return toast({ tone: "neutral", title: `Can't ${verb} this ${TYPE_META[item.type]?.label.toLowerCase() || "one"}`, description: `It is ${ITEM_STATUS[item.status]?.label?.toLowerCase() || item.status}.`, duration: 2200 });
  };
  const [changesText, setChangesText] = useState("");
  // v6: a paused format (settings.formats_paused) is not approved, remade or voiced; only "Don't use it" stays.
  const pausedNote = (item) => toast({ tone: "neutral", title: `${TYPE_META[item.type]?.plural || "These"} are paused`, description: "Only blogs for now. You can turn them back on later.", duration: 2600 });
  const act = {
    approve: (item = sel) => {
      if (!item) return;
      if (d.paused?.has(item.type)) return pausedNote(item);
      if (!canApprove(item)) return why(item, "approve");
      if (item.type === "blog") return setApproveOpen(true);
      advanceFrom(item, "approved");
      d.actions.approve(item);
    },
    /** A sent-back item: cancel the change request and use this version (the fix job then leaves it alone). */
    approveInstead: (item = sel) => {
      if (!item || item.status !== "changes_requested") return;
      if (d.paused?.has(item.type)) return pausedNote(item);
      if (blockOf(item)) return why(item, "approve");
      if (item.type === "blog") return setApproveOpen(true);
      setInsteadOpen(true);
    },
    approveInsteadNow: (item = sel) => {
      if (!item || item.status !== "changes_requested") return;
      advanceFrom(item, "approved");
      d.actions.approve(item);
    },
    /** Shift+A: approve a blog at its default slot without opening the sheet, only when every fact is checked. */
    quickApprove: (item = sel) => {
      if (!item) return;
      if (d.paused?.has(item.type)) return pausedNote(item);
      if (!canApprove(item)) return why(item, "approve");
      if (item.type !== "blog" || !factsClear(item.body)) return act.approve(item);
      // Same default as the Approve sheet (lib/slots.js: the engine's slot rules).
      const slot = defaultBlogSlot(item, d.topicById.get(item.topic_id), { items: d.items, settings: d.settings });
      advanceFrom(item, "approved");
      d.actions.approve(item, { scheduledFor: slot });
    },
    // `socialLater`: the LinkedIn post waits for its carousel (pages not seen yet), so the carousel stays next.
    approveBlog: (iso, social, socialLater) => { advanceFrom(sel, "approved", social?.creativeId ? [social.creativeId] : []); d.actions.approve(sel, { scheduledFor: iso, social, socialLater }); },
    reject: (item = sel) => { if (!item) return; advanceFrom(item, "rejected"); d.actions.reject(item); },
    changes: (text) => { if (!sel) return; if (d.paused?.has(sel.type)) return pausedNote(sel); if (!canChange(sel)) return why(sel, "send back"); setChangesText(typeof text === "string" ? text : ""); setChangesOpen(true); },
    // Close and move on at once; the write runs in the background (it toasts and reverts on failure).
    submitChanges: (text) => { const item = sel; advanceFrom(item, "changes_requested"); d.actions.requestChanges(item, text).catch(() => {}); },
  };

  useHotkeys(
    {
      j: () => step(1),
      k: () => step(-1),
      arrowdown: () => (desktop ? step(1) : false),
      arrowup: () => (desktop ? step(-1) : false),
      a: () => act.approve(),
      "shift+a": () => act.quickApprove(),
      r: () => act.changes(),
      i: () => (desktop ? setDetails((v) => !v) : false),
      u: () => {
        if (!sel || sel.status !== "awaiting_voiceover" || d.paused?.has(sel.type) || voiceoverState(sel, d.jobs).state === "rendering") return false;
        requestVoiceoverUpload();
      },
      e: () => {
        if (!sel || editing) return false;
        if (sel.type !== "blog" || !reviewing(sel)) return why(sel, "edit");
        setEditing(true);
      },
      escape: () => { if (editing) return false; if (details) { setDetails(false); return; } if (liveMode) navigate("/published"); else if (!desktop && id) navigate(`/review${q(filter)}`); else return false; },
    },
    { enabled: !sheetsOpen && d.status === "ready" },
  );

  // E.4.4: once the recording is sent, the viewer moves to the next piece that needs the owner.
  const advanceRef = useRef(null);
  advanceRef.current = (id) => {
    if (liveMode || !sel || sel.id !== id) return;
    const n = nextAfter(sel);
    if (n) navigate(`/review/${n.id}${q(filter)}`, { replace: true });
    else { setDone(filter === "review"); navigate(`/review${q(filter)}`, { replace: true }); }
  };
  useEffect(() => {
    const on = (e) => advanceRef.current?.(e.detail?.id);
    window.addEventListener(VO_SENT_EVENT, on);
    return () => window.removeEventListener(VO_SENT_EVENT, on);
  }, []);

  const loading = d.status === "loading";
  const index = session.current.ids.indexOf(sel?.id);
  const sessionTotal = session.current.ids.length;

  // Phone: the viewer covers the screen, so the page behind it must not scroll (iOS scroll bleed).
  const mobileOpen = !desktop && !!sel;
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const els = [document.documentElement, document.body];
    const prev = els.map((e) => e.style.overflow);
    els.forEach((e) => { e.style.overflow = "hidden"; });
    return () => els.forEach((e, i) => { e.style.overflow = prev[i]; });
  }, [mobileOpen]);

  const nextLive = useMemo(() => d.items
    .filter((i) => i.type === "blog" && i.status === "approved" && i.scheduled_for && new Date(i.scheduled_for) > new Date())
    .sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))[0] || null, [d.items]);
  const doneScreen = <DoneScreen nextLive={nextLive} onOther={() => { setDone(false); setFilter("all"); }} />;
  // What the records say about the jobs behind this screen (lib/truth.js): never a promise of the next run.
  const pub = publishState(d);
  const fixing = fixesState(d);
  const filterSub = FILTERS[filter].sub && !loading ? `${FILTERS[filter].sub}${notRunning(fixing) ? ` The writing run fixes them. ${fixing.words}` : ""}` : null;

  const queue = (
    <div className="flex h-full flex-col">
      <div className="px-4 pb-2 pt-2 md:px-6 lg:px-4 lg:pt-8">
        <div className="flex items-end justify-between">
          <h1 className="font-display text-display-m lg:text-display-l">Review</h1>
          <span className="hidden items-center gap-1 pb-2 text-caption text-ink-mute lg:flex"><Kbd>J</Kbd><Kbd>K</Kbd> move</span>
        </div>
        <Segmented
          className="mt-4 w-full [&>button]:flex-1 [&>button]:justify-center"
          value={filter}
          onChange={(f) => { setDone(false); setFilter(f); }}
          layoutId="review-filter"
          label="Show"
          options={Object.entries(FILTERS).map(([value, f]) => ({ value, label: f.label, count: value === "all" || value === "done" ? null : counts[value] }))}
        />
        {filterSub && <p className="mt-2.5 text-footnote text-ink-mute" data-testid="filter-sub">{filterSub}</p>}
      </div>
      {/* Only the desktop column scrolls itself; on phones the window scrolls, so the group headers stick under the bar. */}
      <div className="min-h-0 flex-1 pb-28 lg:overflow-y-auto lg:pb-6" data-testid="review-queue">
        {loading ? (
          <div className="space-y-2 px-4 pt-2">{Array.from({ length: 6 }, (_, i) => <div key={i} className="flex gap-3 py-2"><Skeleton className="h-12 w-14 shrink-0" /><div className="flex-1 space-y-2 pt-1"><Skeleton className="h-4 w-4/5" /><Skeleton className="h-3 w-1/3" /></div></div>)}</div>
        ) : flat.length === 0 && desktop ? (
          // The queue column is never blank (critique 2 #15).
          <p className="px-4 pt-3 text-callout text-ink-mute" data-testid="queue-empty">Nothing left in {FILTERS[filter].label}.</p>
        ) : flat.length === 0 ? (
          filter === "review" ? doneScreen : <EmptyState icon={Inbox} title="Nothing here">Nothing to show here right now.</EmptyState>
        ) : (
          groups.map((g) => (
            <div key={g.key} className="mb-2">
              {/* Desktop: opaque with a hairline, so a sticky header never paints over a row (B1). Phone: clear until
                  stuck, then the bar's glass (set above). */}
              <div className="sticky top-[calc(44px+env(safe-area-inset-top))] z-[2] flex min-h-[36px] items-center lg:bg-canvas px-8 md:px-10 lg:hairline-b lg:top-0 lg:px-4" data-testid="group-header">
                <span className="tnum min-w-0 flex-1 truncate text-footnote font-semibold text-ink-soft" title={g.topic?.title || undefined}>
                  {/* a group of only the blog already shows its title in the row, so the header is just the date */}
                  {[g.when ? formatDate(g.when, { weekday: "short", day: "numeric", month: "short" }) : null, g.items.every((i) => i.type === "blog") && g.when ? null : g.topic?.title].filter(Boolean).join(" · ") || "Other"}
                </span>
              </div>
              {/* Phone: one inset grouped card per blog (iOS lists); desktop: plain rows in the queue column. */}
              <div className="card mx-4 overflow-hidden md:mx-6 lg:mx-0 lg:overflow-visible lg:rounded-none lg:bg-transparent lg:px-2 lg:pt-1 lg:shadow-none [&>button:first-child>.qsep]:hidden">
                {g.items.map((it) => <QueueRow key={it.id} item={it} topic={g.topic} jobs={d.jobs} quiet={filter === "review"} active={desktop && it.id === sel?.id} onClick={() => open(it)} />)}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const viewer = sel ? (
    <Viewer
      item={sel}
      topic={d.topicById.get(sel.topic_id)}
      desktop={desktop}
      index={liveMode ? -1 : index}
      total={liveMode ? 0 : sessionTotal}
      onStep={step}
      live={liveMode}
      onBack={() => navigate(liveMode ? "/published" : `/review${q(filter)}`)}
      editing={editing}
      setEditing={setEditing}
      details={details}
      setDetails={setDetails}
      act={act}
      onPublish={() => setPublishOpen(true)}
      onPosted={() => setPostedOpen(true)}
      onMedia={() => setMediaOpen(true)}
    />
  ) : desktop && !loading ? (
    <div className="flex h-full items-center justify-center overflow-y-auto">
      {id ? (
        <EmptyState icon={Inbox} title="This is gone">It may have been replaced by a newer copy.</EmptyState>
      ) : flat.length && !done ? (
        <EmptyState icon={Inbox} title="Pick one on the left">Or press J to open the first one.</EmptyState>
      ) : filter === "review" || done ? (
        doneScreen
      ) : (
        <EmptyState icon={Inbox} title="Nothing here">Nothing in “{FILTERS[filter].label}” right now.</EmptyState>
      )}
    </div>
  ) : desktop ? <ViewerSkeleton /> : null;

  // Live viewer: no queue. A missing item says so and offers the way back.
  const liveGone = liveMode && !sel && !loading ? (
    <div className="flex h-full items-center justify-center px-6 py-16">
      <EmptyState icon={Inbox} title="This is gone" action={<Button variant="secondary" onClick={() => navigate("/published")}>Back to Live</Button>}>It may have been removed.</EmptyState>
    </div>
  ) : null;

  return (
    <>
      {desktop ? (
        // The page is exactly the window height minus the demo strip, so the document itself never scrolls and the
        // viewer bar can't be pushed off the top (critique 2 #14).
        <div className="flex h-[calc(100dvh-var(--strip-h,0px))]" data-testid="review-layout">
          {!liveMode && <div className="hairline-r w-[320px] shrink-0">{queue}</div>}
          <div className="relative min-w-0 flex-1">{liveMode && !sel ? liveGone : viewer}</div>
        </div>
      ) : (
        <>
          {liveMode ? liveGone : queue}
          <AnimatePresence>
            {sel && (
              <motion.div
                key="mobile-viewer"
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%", transition: { duration: 0.24, ease: [0.4, 0, 1, 1] } }}
                transition={softSpring}
                className="fixed inset-0 z-50 bg-canvas"
              >
                {viewer}
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}

      {sel && (
        <>
          <ApproveSheet open={approveOpen} onClose={() => setApproveOpen(false)} item={sel} topic={d.topicById.get(sel.topic_id)} onApprove={act.approveBlog} />
          <ChangesSheet open={changesOpen} onClose={() => setChangesOpen(false)} item={sel} initialText={changesText} onSubmit={act.submitChanges} />
          <SaveDeleteSheet open={mediaOpen && canRemoveMedia(sel, d.socialPosts)} onClose={() => setMediaOpen(false)} item={sel} />
          <PostedSheet open={postedOpen} onClose={() => setPostedOpen(false)} item={sel} onSubmit={(url) => d.actions.markPosted(sel, url)} />
          <Confirm
            open={insteadOpen && sel.status === "changes_requested"}
            onClose={() => setInsteadOpen(false)}
            title="Cancel your change request?"
            description={`Studio stops the fix and uses this ${TYPE_META[sel.type]?.label.toLowerCase() || "piece"} as it is. It is approved now.`}
            confirmLabel="Use it as it is"
            onConfirm={() => act.approveInsteadNow(sel)}
          />
          <Confirm
            open={publishOpen && canPublishNow(sel)}
            onClose={() => setPublishOpen(false)}
            title="Put this blog live now?"
            description={sel.status === "approved"
              ? `The publisher puts it on dhitiservices.com the next time it runs. ${pub.words}`
              : `This approves it. The publisher puts it on dhitiservices.com the next time it runs. ${pub.words} ${claimSummary(sel.body)?.facts ? `All ${claimSummary(sel.body).facts} facts have a quote from the source.` : ""}`.trim()}
            confirmLabel="Put it live"
            onConfirm={() => d.actions.publishNow(sel)}
          />
        </>
      )}
    </>
  );
}

/**
 * E.4.7: the queue emptied. No confetti. "Nothing left to review" only when nothing at all needs the owner (the same
 * count as Today); otherwise it says how many things still wait and names the next one (critique 2 #1).
 */
function DoneScreen({ nextLive, onOther }) {
  const d = useData();
  const needs = useNeeds(d);
  const counted = needs.rows.filter((r) => r.count);
  const next = counted[0] || null;
  const left = needs.total;
  const writing = writingState(d);
  const pub = publishState(d);
  // DESIGN-V7 6.4: a calm card, a check that scales in once. No red
  // here (8.1: "Review done" is the shell only), so the way on is a quiet secondary button.
  return (
    <div className="relative flex min-h-full w-full items-center justify-center overflow-hidden px-4 py-12 lg:px-8" data-testid="done-screen" data-left={left}>
      {/* Orbs on desktop only: in the phone list they would be cut by the column edges. */}
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.42, ease: [0.05, 0.7, 0.1, 1] }}
        className="hero-cream relative w-full max-w-[440px] rounded-sheet px-6 pb-6 pt-8 text-center lg:rounded-hero lg:px-10 lg:pb-8 lg:pt-10"
      >
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 380, damping: 22, delay: 0.12 }}
          className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-ok-tint text-ok shadow-sm"
        >
          <Check className="h-7 w-7" strokeWidth={2.25} aria-hidden />
        </motion.span>
        {left > 0 && next ? (
          <>
            <h2 className="mt-6 text-balance font-display text-display-s text-ink">Pieces done</h2>
            <p className="mx-auto mt-2 max-w-[34ch] text-pretty text-body text-ink-soft">{counted.length === 1 ? `${counted[0].label} still ${left === 1 ? "needs" : "need"} you.` : `${left} things still need you: ${counted.map((r) => r.label).join(", ")}.`}</p>
            <div className="mt-8 flex w-full flex-col gap-2">
              <Button variant="secondary" size="lg" onClick={() => navigate(next.to)} data-testid="done-next">{next.cta}</Button>
              <Button variant="plain" size="lg" onClick={() => navigate("/")}>Back to Today</Button>
            </div>
          </>
        ) : (
          <>
            <h2 className="mt-6 text-balance font-display text-display-s text-ink">Nothing left to review</h2>
            <p className="mx-auto mt-2 max-w-[34ch] text-pretty text-body text-ink-soft">
              {nextLive
                ? `The next blog is planned for ${formatDate(nextLive.scheduled_for, { weekday: "long", day: "numeric", month: "long" })}, ${formatTime(nextLive.scheduled_for)}.${notRunning(pub) ? ` Publishing: ${pub.words}` : ""}`
                : `Blog writing: ${notRunning(writing) ? "" : `${writing.rule} `}${writing.words}`}
            </p>
            <div className="mt-8 flex w-full flex-col gap-2">
              <Button variant="secondary" size="lg" onClick={() => navigate("/")}>Back to Today</Button>
              <Button variant="plain" size="lg" onClick={onOther}>Review something else</Button>
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}

// A sent-back item is being fixed: it is approved only on purpose, from More ("Approve this version instead"). A blog
// that fails a website check can't go live, so Approve waits until it is fixed (the reason shows at the top).
const blockOf = (i) => publishBlock(i, ARTICLES, ARTICLES_AT);
const canApprove = (i) => i.status === "pending_review" && !blockOf(i) && (i.type !== "blog" || blogVerdict(i.body || {}).passed);
/** Put live now: an approved blog, or a blog waiting for review whose facts all have a quote (never a sent-back one). */
const canPublishNow = (i) => i?.type === "blog" && !blockOf(i) && (i.status === "approved" || (i.status === "pending_review" && factsClear(i.body)));

const canChange = (i) => ["pending_review", "awaiting_voiceover", "changes_requested", "failed", "approved"].includes(i.status);

/** The item's status chip; a reel getting the owner's voice shows that state instead of "Needs your voice". */
function ItemStatus({ item, jobs, size = "sm", calm }) {
  // v6: a paused format that is still waiting on the owner says "Paused", not "Needs your voice" or "Ready for you".
  const { paused } = useData();
  if (paused?.has(item.type) && ["pending_review", "awaiting_voiceover", "changes_requested", "failed", "generating"].includes(item.status)) return <Chip tone="neutral" size={size}>Paused</Chip>;
  const vo = voiceoverChip(item, jobs);
  // `calm` (queue rows): a "needs you" chip keeps its words with an ink dot, so the list never adds a red next to the
  // viewer's Approve (DESIGN-V7 8.1: Review is the shell plus Approve).
  const m = vo || ITEM_STATUS[item.status] || { label: item.status || "Unknown", tone: "neutral" };
  if (calm && m.tone === "brand") return <Chip tone="neutral" dot size={size}>{m.label}</Chip>;
  return vo ? <Chip tone={vo.tone} pulse={vo.pulse} size={size}>{vo.label}</Chip> : <StatusChip map={ITEM_STATUS} status={item.status} size={size} />;
}

/** The date a group of pieces belongs to: when the blog went live, else when it goes live, else the planned day. */
function groupDate(items, topic) {
  if (!topic) return null;
  const blog = items.find((i) => i.topic_id === topic.id && i.type === "blog" && i.status !== "rejected");
  if (blog?.published_at) return blog.published_at;
  if (blog?.scheduled_for) return blog.scheduled_for;
  return topic.planned_publish_date ? dateOnly(topic.planned_publish_date).toISOString() : null;
}

/** "now", "12m", "2h", "3d", then the date: compact enough for a queue row. */
function shortAgo(v) {
  const m = Math.max(0, Math.round((Date.now() - new Date(v).getTime()) / 60000));
  if (!Number.isFinite(m)) return "";
  if (m < 1) return "now";
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.round(m / 60)} h`;
  if (m < 1440 * 7) return `${Math.round(m / 1440)} d`;
  return formatDate(v, { day: "numeric", month: "short" });
}

const rowTitle = pieceTitle;

/**
 * One row. `quiet` (For you): only exception chips ("Needs your voice"), no "Ready for you" on every row and no age
 * (critique 1 #18). Every thumbnail sits in the same 56x56 slot, so the left edge is straight.
 */
function QueueRow({ item, topic, jobs, active, onClick, quiet }) {
  const { assets } = useData();
  const showMeta = !quiet || item.status !== "pending_review";
  return (
    <button
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={cx(
        "group relative flex min-h-[72px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors duration-quick lg:min-h-[64px] lg:rounded-control lg:px-2.5 lg:py-2",
        // Selected is neutral and raised (DESIGN-V7 2.2): white on light, surface-raised on dark, never a darker fill
        // (ink-mute on fill-strong over the new canvas fell to 4.4:1).
        // Only where the viewer is beside the list (lg): on a phone there is no detail pane, so a kept highlight would
        // read as stuck. The raised pill alone marks it, as in the sidebar.
        active ? "active:bg-fill-strong lg:bg-surface lg:shadow-sm dark:lg:bg-surface-raised" : "hover:bg-fill active:bg-fill-strong",
      )}
      data-testid="queue-row"
    >
      <span className="qsep hairline-t pointer-events-none absolute left-[84px] right-0 top-0 lg:hidden" aria-hidden />
      <ItemThumb item={item} radius="rounded-control lg:rounded-tag" className="h-14 w-14 lg:h-12 lg:w-12" />
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2 text-body font-medium text-ink lg:text-headline lg:font-semibold">{rowTitle(item, topic, assets)}</div>
        {showMeta && (
          <div className="mt-1 flex items-center gap-2">
            <ItemStatus item={item} jobs={jobs} calm />
            {!quiet && <span className="tnum ml-auto whitespace-nowrap text-footnote text-ink-mute" title={item.updated_at ? `Updated ${new Date(item.updated_at).toLocaleString("en-IN")}` : undefined}>{shortAgo(item.updated_at || item.created_at)}</span>}
          </div>
        )}
      </div>
    </button>
  );
}

function ViewerSkeleton() {
  return (
    <div className="flex h-full flex-col">
      <div className="hairline-b flex h-[60px] items-center gap-3 px-6"><Skeleton className="h-5 w-48" /><div className="flex-1" /><Skeleton className="h-10 w-28" /><Skeleton className="h-10 w-28" /></div>
      <div className="mx-auto w-full max-w-[680px] p-8"><Skeleton className="aspect-[16/9] w-full rounded-card" /><Skeleton className="mt-8 h-8 w-3/4" /><Skeleton className="mt-4 h-4 w-full" /><Skeleton className="mt-2 h-4 w-5/6" /></div>
    </div>
  );
}

/**
 * The item's story in date order (critique 2 #16). A system touch is not a change: "Fixed after your note" shows
 * only when Studio made a new version after the owner sent it back.
 */
function History({ item }) {
  const day = (v) => formatDate(v, { day: "numeric", month: "short", year: "numeric" });
  const events = [
    item.created_at && { at: item.created_at, text: "Made" },
    item.approved_at && { at: item.approved_at, text: "Approved" },
    item.published_at && { at: item.published_at, text: item.type === "blog" ? "Went live" : "Posted" },
    item.media_removed_at && { at: item.media_removed_at, text: "Files deleted" },
  ].filter(Boolean);
  // A new version after a change request: dated when the last change is the fix itself (before any approval).
  if ((Number(item.version) || 1) > 1 && item.feedback) {
    const fixAt = item.updated_at && (!item.approved_at || item.updated_at <= item.approved_at) ? item.updated_at : null;
    events.push({ at: fixAt || item.approved_at || item.published_at || item.created_at, text: "Fixed after your note", undated: !fixAt });
  }
  events.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return (
    <MetaSection title="History">
      <ul className="space-y-1.5 text-footnote text-ink-soft" data-testid="history">
        {events.map((e, i) => <li key={i}>{e.text}{e.undated ? "" : ` ${day(e.at)}`}</li>)}
      </ul>
    </MetaSection>
  );
}

function Viewer({ item, topic, desktop, index, total, onStep, onBack, live: liveView, editing, setEditing, details, setDetails, act, onPublish, onPosted, onMedia }) {
  const d = useData();
  const T = TYPE_META[item.type];
  const [variant, setVariant] = useGraphicVariant(item);
  const baseName = item.body?.slug || topic?.primary_keyword || topic?.title || item.type;
  const parentBlog = item.parent_id ? d.itemById.get(item.parent_id) : null;
  const wide = useIsDesktop("(min-width: 1600px)"); // Details as a right column; below that a slide-in panel
  const swipe = useSwipe(onStep);
  const live = ["approved", "published"].includes(item.status);
  const makingStopped = notRunning(fixesState(d));

  let stage, meta;
  if (item.status === "generating") {
    stage = (
      <div className="mx-auto flex max-w-[560px] flex-col items-center pt-10 text-center" data-testid="making">
        <AgentAvatar agent={AGENT_BY_KEY[item.type === "blog" ? "blog-writer" : "media-maker"]} size={64} status={makingStopped ? "stopped" : "working"} ring="rgb(var(--canvas))" />
        <div className="mt-5 text-title-2 font-semibold text-ink">{makingStopped ? "Not finished" : "Being made"}</div>
        <p className="mt-2 text-body text-ink-mute">{makingStopped ? `The writing run makes it. ${fixesState(d).words}` : "It shows up here when it's ready."}</p>
        <Skeleton className={cx("mt-8 w-2/3 rounded-card", item.type === "blog" ? "aspect-[16/9]" : "aspect-[4/5]")} />
      </div>
    );
  } else if (item.media_removed_at && item.type !== "blog") {
    // The files are gone (deleted by the owner after posting): say so instead of broken pictures.
    stage = <MediaRemovedStage item={item} />;
    meta = item.type === "carousel" ? <CarouselMeta item={item} baseName={baseName} /> : item.type === "graphic" ? <GraphicMeta item={item} variant={variant} baseName={baseName} /> : <VideoMeta item={item} baseName={baseName} />;
  } else if (item.type === "blog") {
    stage = <BlogArticle item={item} editing={editing} setEditing={setEditing} onAskFix={(text) => act.changes(text)} />;
    meta = <BlogMeta item={item} topic={topic} />;
  } else if (item.type === "carousel") {
    stage = <CarouselStage item={item} />;
    meta = <CarouselMeta item={item} baseName={baseName} />;
  } else if (item.type === "graphic") {
    stage = <GraphicStage item={item} variant={variant} setVariant={setVariant} />;
    meta = <GraphicMeta item={item} variant={variant} baseName={baseName} />;
  } else if (item.type === "video") {
    stage = <VideoStage item={item} />;
    meta = <VideoMeta item={item} baseName={baseName} />;
  }
  const detailsPanel = meta ? <>{meta}<History item={item} /></> : null;

  // Each new item opens at the top; a link with focus=problem (Today's "went wrong" notice) brings the problem into view.
  const scroller = useRef(null);
  const { search } = useLocation();
  const focus = search.get("focus");
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; }, [item.id]);
  useEffect(() => {
    // focus=problem: Today's "went wrong" row; focus=linkedin: "LinkedIn post to OK" opens at the post.
    if (focus !== "problem" && focus !== "linkedin") return undefined;
    const t = setTimeout(() => (focus === "problem" ? document.getElementById("problem") : document.querySelector('[data-testid="li-card"]'))?.scrollIntoView({ block: focus === "problem" ? "nearest" : "start" }), 160);
    return () => clearTimeout(t);
  }, [item.id, focus]);

  // Phone: toasts float 12 px above the action bar, whatever its height (a state chip makes it taller).
  const barRef = useRef(null);
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return undefined;
    const root = document.documentElement;
    const set = () => root.style.setProperty("--toast-bottom", `${Math.round(window.innerHeight - el.getBoundingClientRect().top) + 12}px`);
    set();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); root.style.removeProperty("--toast-bottom"); };
  }, [desktop]);

  // The blog's LinkedIn post did not go out (or its comment didn't): the first thing on screen, with Try again.
  const liPost = item.type === "blog" ? d.socialByBlog.get(item.id) : null;
  const liProblem = liPost && (liPost.status === "failed" || (liPost.status === "published" && liPost.comment_status === "failed")) ? liPost : null;
  /** Change time: the Goes live picker (desktop: in the Details panel; phone: in the details at the end). */
  const changeTime = () => {
    if (desktop && !wide) setDetails(true);
    setTimeout(() => document.getElementById("goes-live")?.scrollIntoView({ block: "center", behavior: "smooth" }), desktop && !wide ? 320 : 0);
  };

  const fixes = fixesState(d);
  const banner = item.status === "changes_requested" && item.feedback ? (
    <div id="my-note" className="mx-auto mb-6 flex max-w-[680px] scroll-mt-6 gap-3 rounded-card bg-warn-tint p-4">
      <MessageSquareWarning className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
      <div className="min-w-0 flex-1">
        <div className="text-callout font-semibold text-ink">Sent back. Waiting for the fix.</div>
        {notRunning(fixes) && <p className="text-callout text-ink-soft" data-testid="fix-state">The writing run makes the fix. {fixes.words}</p>}
        <p className="mt-0.5 whitespace-pre-wrap text-callout text-ink-soft">{item.feedback}</p>
      </div>
    </div>
  ) : item.status === "failed" && item.error ? (
    <div id="problem" className="mx-auto mb-6 flex max-w-[680px] scroll-mt-6 gap-3 rounded-card bg-warn-tint p-4" data-testid="problem">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
      <div className="text-callout text-ink-soft"><span className="font-semibold text-ink">Something went wrong. </span>{item.error} Tap Try again and say what to change.</div>
    </div>
  ) : liProblem ? (
    <div id="problem" className="mx-auto mb-6 flex max-w-[680px] scroll-mt-6 gap-3 rounded-card bg-warn-tint p-4" role="alert" data-testid="problem">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
      <div className="min-w-0 flex-1 text-callout text-ink-soft">
        <div className="font-semibold text-ink">{liProblem.status === "failed" ? "The LinkedIn post didn't go out." : "The LinkedIn comment with the blog link didn't go out."}</div>
        <p className="mt-0.5">{liProblem.last_error ? `${liProblem.last_error} ` : ""}{liProblem.status === "failed" ? "Check the post below, then try again." : "The post itself is live. Tap Try again to send the comment."}</p>
      </div>
    </div>
  ) : null;

  // Creatives have no fact list: say so, so a number on a slide is checked by eye against the blog (review only).
  const creativeNote = item.type !== "blog" && ["pending_review", "awaiting_voiceover"].includes(item.status) ? (
    <div className="mx-auto mb-5 flex max-w-[680px] items-start gap-2.5 rounded-card bg-fill px-4 py-3 text-footnote text-ink-soft" data-testid="creative-facts-note">
      <Info className="mt-px h-4 w-4 shrink-0 text-ink-mute" />
      <span>Studio checks facts in the blog only. Check that every number here is the same as in the blog.</span>
    </div>
  ) : null;

  const label = `${T.label}${total > 0 && index >= 0 ? ` · ${index + 1} of ${total}` : ""}`;
  // The toolbar sits over the article (DESIGN-V7 6.4): clear at the top, the bar's glass and hairline once text scrolls
  // under it. One class on the bar, set at most once a frame; no React state, so scrolling never re-renders the viewer.
  const bar = useRef(null);
  const tick = useRef(0);
  const onScroll = () => {
    if (tick.current) return;
    tick.current = requestAnimationFrame(() => {
      tick.current = 0;
      bar.current?.toggleAttribute("data-scrolled", (scroller.current?.scrollTop || 0) > 4);
    });
  };
  useEffect(() => { bar.current?.removeAttribute("data-scrolled"); return () => cancelAnimationFrame(tick.current); }, [item.id]);

  return (
    <div className="flex h-full flex-col">
      {/* top bar: over the article, so the text scrolls under its glass */}
      {desktop ? (
        <div ref={bar} className="group relative z-20 -mb-[60px] flex h-[60px] shrink-0 items-center gap-2 px-4 xl:px-6">
          <span className="glass pointer-events-none absolute inset-0 -z-10 opacity-0 shadow-bar transition-opacity duration-quick group-data-[scrolled]:opacity-100" aria-hidden />
          {liveView && (
            <button type="button" onClick={onBack} className="hit -ml-2 mr-1 flex h-10 shrink-0 items-center gap-0.5 rounded-control pl-1 pr-3 text-callout font-semibold text-ink-soft transition-colors hover:bg-fill hover:text-ink" data-testid="back-to-live">
              <ChevronLeft className="h-5 w-5" strokeWidth={2} /> Live
            </button>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-headline font-semibold text-ink" title={topic?.title || itemTitle(parentBlog) || undefined}>{rowTitle(item, topic, d.assets)}</span>
              {/* Only states worth noticing get a chip here; "Ready for you" is implied, and the title gets the room. */}
              {item.status !== "pending_review" && <span className="shrink-0"><ItemStatus item={item} jobs={d.jobs} calm /></span>}
            </div>
            <div className="tnum truncate text-footnote text-ink-mute">{[total > 0 && index >= 0 ? `${index + 1} of ${total}` : "", item.type === "blog" ? topic?.category : topic?.title || itemTitle(parentBlog)].filter(Boolean).join(" · ")}</div>
          </div>
          {/* Quiet Details toggle first, then Ask for changes, More, and the primary on the far right (critique 1 #20). */}
          {!wide && meta && (
            <IconButton icon={PanelRight} label="Details (I)" active={details} onClick={() => setDetails((v) => !v)} aria-expanded={details} data-testid="details-toggle" />
          )}
          <ActionBar item={item} act={act} onPublish={onPublish} onPosted={onPosted} onMedia={onMedia} setEditing={setEditing} onChangeTime={changeTime} liProblem={liProblem} />
        </div>
      ) : (
        <div ref={bar} className="group relative z-20 -mb-[calc(44px+env(safe-area-inset-top))] flex h-[calc(44px+env(safe-area-inset-top))] shrink-0 items-center px-1 pt-[env(safe-area-inset-top)]" {...swipe}>
          <span className="glass pointer-events-none absolute inset-0 -z-10 opacity-0 shadow-bar transition-opacity duration-quick group-data-[scrolled]:opacity-100" aria-hidden />
          <button onClick={onBack} aria-label={liveView ? "Back to Live" : "Back"} className="flex h-11 w-11 items-center justify-center rounded-full text-ink active:opacity-60"><ChevronLeft className="h-7 w-7" strokeWidth={2} /></button>
          <div className="tnum min-w-0 flex-1 truncate text-center text-headline font-semibold" data-testid="viewer-title">{label}</div>
          <span className="w-11 shrink-0" aria-hidden />
        </div>
      )}

      {/* body */}
      <div className="relative flex min-h-0 flex-1">
        <div ref={scroller} onScroll={onScroll} className={cx("cq min-w-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline-offset-[-2px]", desktop ? "scroll-pt-[72px]" : "scroll-pt-[calc(56px+env(safe-area-inset-top))]")} tabIndex={0} role="region" aria-label={`${T.label} preview`}>
          <motion.div
            key={item.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
            className={cx("px-4 md:px-6", desktop ? "pb-16 pt-[100px] lg:px-10" : "pb-40 pt-[calc(60px+env(safe-area-inset-top))]")}
          >
            {!desktop && item.status !== "pending_review" && (
              <div className="mx-auto mb-4 flex max-w-[680px] items-center gap-2">
                <ItemStatus item={item} jobs={d.jobs} size="md" calm />
                {item.status === "published" && item.published_at && <span className="text-footnote text-ink-mute">Live since {formatDate(item.published_at, { weekday: "short", day: "numeric", month: "short" })}</span>}
              </div>
            )}
            {banner}
            {creativeNote}
            <div className="mx-auto max-w-[680px]">{stage}</div>
            {meta && !desktop && <div className="card mx-auto mt-10 max-w-[680px] overflow-hidden" data-testid="details-inline">{detailsPanel}</div>}
            {item.status !== "generating" && live && <FreeSpaceCard item={item} onOpen={onMedia} />}
          </motion.div>
        </div>
        {desktop && meta && wide && (
          <aside className="hairline-l w-[340px] shrink-0 overflow-y-auto bg-surface pt-[60px]" data-testid="details-panel">{detailsPanel}</aside>
        )}
        <AnimatePresence>
          {desktop && meta && !wide && details && (
            <motion.aside
              key="details"
              initial={{ x: 400 }}
              animate={{ x: 0 }}
              exit={{ x: 400, transition: { duration: 0.24, ease: [0.4, 0, 1, 1] } }}
              transition={softSpring}
              className="popover absolute bottom-0 right-0 top-[60px] z-30 w-[380px] overflow-y-auto rounded-none rounded-tl-card"
              data-testid="details-panel"
              aria-label="Details"
            >
              <div className="flex items-center justify-between px-5 pt-4">
                <h2 className="text-title-3 font-semibold">Details</h2>
                <IconButton icon={X} label="Close details" onClick={() => setDetails(false)} />
              </div>
              {detailsPanel}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {!desktop && (
        <div ref={barRef} className="fixed inset-x-3 bottom-[max(8px,calc(var(--safe-bottom)-12px))] z-30" {...swipe} data-testid="action-bar">
          <ActionBar item={item} act={act} onPublish={onPublish} onPosted={onPosted} onMedia={onMedia} setEditing={setEditing} onChangeTime={changeTime} liProblem={liProblem} compact />
        </div>
      )}
    </div>
  );
}

/** "Planned for Mon 7 Dec, 10:00 am" (one line): the plan, not a promise. A date that passed says so. */
const planned = (iso) => `${new Date(iso) < new Date() ? "Was planned" : "Planned"} for ${formatDate(iso, { weekday: "short", day: "numeric", month: "short" }).replace(",", "")}, ${formatTime(iso)}`;

/**
 * UI-SPEC E.4 action table. Phone: a grid [secondary 1fr] [primary 1.4fr] [More 50], labels of at most two words, and
 * an optional one-line state chip above it ("Planned for Mon 7 Dec, 10:00 am"). Desktop: Ask for changes (R), More, then
 * the primary (A) on the far right.
 */
function ActionBar({ item, act, onPublish, onPosted, onMedia, setEditing, onChangeTime, liProblem, compact }) {
  const d = useData();
  const toast = useToast();
  const s = item.status;
  const size = compact ? "lg" : "md";
  // A creative that LinkedIn posts by itself: no manual posting, so it can never go out twice.
  const auto = autoPostOf(item, d.socialByBlog, d.items);
  // A promise to post by itself is shown only while the records back it.
  const liOff = auto && !["publishing", "published", "failed"].includes(auto.status) && ["off", "paused", "stale"].includes(linkedInState(d).state);
  const autoLocked = auto && ["approved", "publishing", "published"].includes(auto.status);
  const blog = item.parent_id ? d.itemById.get(item.parent_id) : null;
  const paused = !!d.paused?.has(item.type);
  const vo = s === "awaiting_voiceover" && !paused ? voiceoverState(item, d.jobs) : null;
  const voBusy = vo?.state === "rendering";
  const voStage = useVoiceStage(item.id);
  const url = item.type === "blog" ? blogUrl(item) : item.published_url;
  const { video } = item.type === "video" ? videoAssets(d.assets, item) : {};
  const checks = item.type === "blog" && s === "pending_review" ? blogVerdict(item.body || {}) : null;
  const checksBad = !!checks && !checks.passed;
  const stop = blockOf(item); // an old update, or a post that is already live
  // Red flags (a regulation, a money amount, a claim about Dhiti): their count sits next to Approve; never a block.
  const flags = checks && !checksBad ? beforeApprove(item.body).red.length : 0;
  const copyLink = url && { label: "Copy link", icon: Link2, onClick: async () => { if (await copyText(url)) toast({ tone: "ok", title: "Link copied", duration: 2000 }); } };
  const liTry = liProblem && liProblem.status === "published" && liProblem.comment_status === "failed";
  const toLiCard = () => document.querySelector('[data-testid="li-card"]')?.scrollIntoView({ block: "start", behavior: "smooth" });
  const more = [
    item.type === "blog" && reviewing(item) && { label: "Edit text", icon: Pencil, onClick: () => setEditing(true), kbd: compact ? undefined : "E" },
    s === "changes_requested" && item.feedback && { label: "Show my note", icon: MessageSquareWarning, onClick: () => document.getElementById("my-note")?.scrollIntoView({ block: "start" }) },
    // Sent back: it waits for the fix, so the bar has no main button; using this version after all is in More.
    s === "changes_requested" && !paused && { label: "Cancel my change request", icon: Undo2, onClick: () => act.approveInstead(item) },
    canPublishNow(item) && !checksBad && { label: "Put it live now", icon: Rocket, onClick: onPublish },
    item.type === "video" && video && !item.media_removed_at && { label: s === "awaiting_voiceover" ? "Download silent preview" : "Download", icon: Download, onClick: () => downloadPath(video.storage_path, downloadName(item.body?.slug || "reel", video, "reel")) },
    voBusy && { label: "Replace the recording", icon: Mic, onClick: () => requestVoiceoverUpload() },
    item.type !== "blog" && s === "approved" && !auto && { label: "I posted it", icon: Send, onClick: onPosted },
    auto && blog && !compact && { label: "Open the blog", icon: FileText, onClick: () => navigate(`/review/${blog.id}?filter=all`) },
    s === "approved" && item.type === "blog" && !compact && !stop && { label: "Change time", icon: CalendarClock, onClick: onChangeTime },
    ((s === "approved" && !autoLocked) || (s === "rejected" && !paused)) && { label: s === "approved" ? "Undo approval" : "Bring it back", icon: RotateCcw, onClick: () => d.actions.unapprove(item) },
    canRemoveMedia(item, d.socialPosts) && { label: "Save a copy and delete files", icon: Trash2, onClick: onMedia },
    s === "published" && url && liProblem && { label: "See it live", icon: ExternalLink, onClick: () => openSafe(url) },
    // Google has no API for "Request indexing": open the post in Search Console URL inspection and press it there.
    item.type === "blog" && s === "published" && url && { label: "Request indexing in Google", icon: Search, onClick: () => openSafe(searchConsoleUrl(url)) },
    copyLink,
    "divider",
    s !== "rejected" && s !== "published" && !autoLocked && { label: "Don't use it", icon: X, onClick: () => act.reject(item) },
  ].filter(Boolean);
  const cleanMore = more.filter((m, i, arr) => !(m === "divider" && (i === 0 || i === arr.length - 1 || arr[i - 1] === "divider")));

  const changes = (
    <Button size={size} variant="secondary" icon={compact ? undefined : MessageSquareWarning} onClick={() => act.changes()} kbd={compact ? null : "R"} data-testid="changes-action">
      {compact ? "Changes" : "Ask for changes"}
    </Button>
  );

  let secondary = null;
  let primary = null;
  let state = null; // one line above the phone bar (desktop: beside the buttons)
  if (paused && ["pending_review", "awaiting_voiceover", "changes_requested", "failed", "generating", "rejected"].includes(s)) {
    // v6: paused format. No make, voice or approve buttons; "Don't use it" stays in More.
    state = <Chip tone="neutral" data-testid="paused-state">{TYPE_META[item.type]?.plural || "This format"} are paused. Only blogs for now.</Chip>;
  } else if (s === "pending_review") {
    secondary = changes;
    primary = (
      <Button size={size} variant="primary" icon={Check} onClick={() => act.approve(item)} disabled={checksBad || !!stop} aria-describedby={stop || checksBad || flags ? `why-${item.id}` : undefined} kbd={compact ? null : "A"} title={checksBad ? "Fix the website check first" : item.type === "blog" ? "A: pick the time · Shift+A: approve for the planned day" : "A"} data-testid="approve-action">Approve</Button>
    );
    if (stop) state = <span id={`why-${item.id}`} title={stop.words} className="text-footnote font-medium text-warn" data-testid="approve-why">{stop.short}</span>;
    else if (checksBad) state = <span id={`why-${item.id}`} className="text-footnote font-medium text-warn" data-testid="approve-why">Fix the {checks.messages.length === 1 ? "thing" : `${checks.messages.length} things`} at the top first</span>;
    else if (flags) state = <span id={`why-${item.id}`} className="text-footnote font-semibold text-danger" data-testid="approve-flags">{flags} red {flags === 1 ? "flag" : "flags"} to read</span>;
  } else if (s === "changes_requested") {
    // The banner above already says "Sent back. Waiting for the fix."; the bar only says there is nothing to do.
    state = <span className="text-footnote font-medium text-ink-mute" data-testid="sent-back-state">Waiting for the fix</span>;
  } else if (s === "awaiting_voiceover") {
    secondary = changes;
    // One primary: "Add voice" picks the file, then "Send voice" uploads it (critique 1 #1).
    primary = voStage.staged || voStage.busy ? (
      <Button size={size} variant="primary" icon={UploadCloud} onClick={() => requestVoiceoverSend()} loading={voStage.busy} disabled={voStage.busy} data-testid="vo-send-action">
        {voStage.busy ? "Sending…" : "Send voice"}
      </Button>
    ) : (
      <Button size={size} variant="primary" icon={Mic} onClick={() => requestVoiceoverUpload()} disabled={voBusy} kbd={compact ? null : "U"} title="U: choose your recording" data-testid="vo-upload-action">
        {voBusy ? "Adding your voice…" : "Add voice"}
      </Button>
    );
  } else if (s === "approved" && item.type === "blog") {
    secondary = changes;
    state = <Chip title={stop?.words} tone={stop || !item.scheduled_for || new Date(item.scheduled_for) < new Date() || notRunning(publishState(d)) ? "warn" : "ok"} data-testid="goes-live-state">{stop ? `Can't go live: ${stop.short.replace(/^./, (c) => c.toLowerCase())}` : item.scheduled_for ? planned(item.scheduled_for) : "Approved, no date"}</Chip>;
    if (stop) primary = <Button size={size} variant="secondary" icon={RotateCcw} onClick={() => d.actions.unapprove(item)}>Take it back</Button>;
    else if (compact) primary = <Button size={size} variant="secondary" icon={CalendarClock} onClick={onChangeTime} data-testid="change-time">Change time</Button>;
  } else if (s === "approved" && auto) {
    state = <Chip tone={liOff ? "warn" : "ok"} data-testid="auto-post-state"><Linkedin className="h-3.5 w-3.5" aria-hidden />{liOff ? "LinkedIn is not posting by itself now" : autoPostWords(auto)}</Chip>;
    if (compact && blog) primary = <Button size={size} variant="secondary" icon={FileText} onClick={() => navigate(`/review/${blog.id}?filter=all`)}>Open the blog</Button>;
  } else if (s === "approved") {
    primary = <Button size={size} variant="primary" icon={Send} onClick={onPosted}>I posted it</Button>;
  } else if (s === "rejected") {
    primary = <Button size={size} variant="secondary" icon={Undo2} onClick={() => d.actions.unapprove(item)}>Bring it back</Button>;
  } else if (s === "published" && liProblem) {
    // The problem comes first: Try again (the comment) or open the post to fix it; See it live moves to More.
    primary = liTry
      ? <Button size={size} variant="primary" icon={RotateCcw} onClick={() => d.actions.retryComment(liProblem)} data-testid="problem-retry">Try again</Button>
      : <Button size={size} variant="primary" icon={Linkedin} onClick={toLiCard} data-testid="problem-open">Fix the post</Button>;
  } else if (s === "published" && url) {
    // An outbound link, not a decision: secondary, so red stays for Approve and real fixes (8.1).
    primary = <Button size={size} variant="secondary" icon={ExternalLink} onClick={() => openSafe(url)}>See it live</Button>;
  } else if (s === "failed") {
    primary = <Button size={size} variant="primary" icon={RotateCcw} onClick={() => act.changes()}>Try again</Button>;
  }

  const menu = cleanMore.length > 0 && (
    <Menu
      items={cleanMore}
      side={compact ? "top" : "bottom"}
      trigger={({ toggle, open, triggerProps }) => (
        <IconButton icon={MoreHorizontal} label="More actions" onClick={toggle} active={open} {...triggerProps} className={compact ? "h-[52px] w-[52px] !rounded-full bg-fill" : ""} />
      )}
      className="shrink-0"
    />
  );

  // Phone: one floating capsule like the tab bar, but solid and opaque (DESIGN-V7 6.4: no blur, the toolbar already
  // blurs; fully opaque so article text never ghosts through it). A state line floats above it as its own pill.
  const capsule = "rounded-full bg-surface p-1.5 shadow-[0_0_0_1px_rgb(255_255_255/0.6),var(--shadow-lg)] dark:bg-surface-raised dark:shadow-hair-lg";
  if (compact && !secondary && !primary) {
    // Nothing to do here (sent back, posts by itself): the state on the left, More on the right.
    return (
      <div className={cx(capsule, "flex min-h-[64px] items-center justify-between gap-3 pl-4")}>
        <div className="min-w-0" data-testid="bar-state">{state}</div>
        {menu}
      </div>
    );
  }
  if (compact) {
    const cols = [secondary && "minmax(0,1fr)", primary && "minmax(0,1.4fr)", menu && "52px"].filter(Boolean).join(" ");
    return (
      <>
        {state && (
          <div className="mb-2 flex justify-center" data-testid="bar-state">
            <span className={cx("inline-flex min-h-[32px] max-w-full items-center rounded-full bg-surface p-1 shadow-md dark:bg-surface-raised dark:shadow-hair-lg", typeof state.type === "string" && "px-3")}>{state}</span>
          </div>
        )}
        <div className={cx(capsule, "grid items-center gap-1.5 [&>button]:w-full [&>button]:!rounded-full")} style={{ gridTemplateColumns: cols }}>
          {secondary}
          {primary}
          {menu}
        </div>
      </>
    );
  }
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2">
      {state}
      {secondary}
      {menu}
      {primary}
    </div>
  );
}
