import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { POLL_MS, UNDO_MS } from "./config.js";
import { useToast } from "../components/Toast.jsx";
import { formatDateTime } from "./format.js";
import { setDownloadErrorHandler } from "./media.js";
import { TYPE_META, JOB_KIND, voiceoverState } from "./model.js";
import { afterDate, afterDue, afterLive, afterSentBack, afterVoice, afterWriting } from "./truth.js";
import { friendlyError, FORMAT_LABEL, formatOptions, autoPostOf, otherPostOf } from "./linkedin.js";
import { mb } from "./learning.js";
import { factsClear } from "./claims.js";

const DataContext = createContext(null);
export const useData = () => useContext(DataContext);

const EMPTY = {
  settings: {}, runs: [], briefs: [], topics: [], items: [], assets: [], jobs: [], library: [], socialPosts: [], linkedin: null,
  // v5: learning loop + storage. null = not loaded (the screens say so instead of showing empty or zero).
  lessons: null, proposals: null, scorecards: null, storage: null, storageFailed: false, learningFailed: false,
};
const TABLE_KEY = { content_items: "items", jobs: "jobs", runs: "runs", topics: "topics", library_assets: "library", social_posts: "socialPosts" };
const SORTS = {
  items: (a, b) => (b.created_at || "").localeCompare(a.created_at || ""),
  jobs: (a, b) => (b.created_at || "").localeCompare(a.created_at || ""),
  runs: (a, b) => (b.started_at || "").localeCompare(a.started_at || ""),
  topics: (a, b) => (b.week_start || "").localeCompare(a.week_start || "") || (a.priority ?? 0) - (b.priority ?? 0),
  library: (a, b) => (b.created_at || "").localeCompare(a.created_at || ""),
  socialPosts: (a, b) => (b.created_at || "").localeCompare(a.created_at || ""),
};

function upsert(list, row, key) {
  const i = list.findIndex((r) => r.id === row.id);
  const next = i === -1 ? [row, ...list] : list.map((r, j) => (j === i ? { ...r, ...row } : r));
  return SORTS[key] ? [...next].sort(SORTS[key]) : next;
}

/* Saved copies (UI-SPEC E.9): which stored files the owner saved, per item. Set per file, only when the download or
   share started without an error. Kept in memory and mirrored to sessionStorage (this tab). */
const SAVED_KEY = "dhiti.saved";
function loadSaved() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(SAVED_KEY) || "{}");
    return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, { paths: new Set(v.paths || []), at: v.at || null }]));
  } catch { return {}; }
}
function storeSaved(map) {
  try { sessionStorage.setItem(SAVED_KEY, JSON.stringify(Object.fromEntries(Object.entries(map).map(([k, v]) => [k, { paths: [...v.paths], at: v.at }])))); } catch { /* private mode */ }
}

/* "Post on LinkedIn when I approve the carousel" (critique 2 #2). Approving a blog with the LinkedIn switch on while
   some carousel pages are not seen yet approves the blog now; the post waits, and the carousel's own Approve then
   approves the post with exactly the text the owner saw. Kept per post in this browser (localStorage). If it is lost,
   the post simply waits on Today as "LinkedIn post to OK": nothing is ever approved without the owner's tap. */
const INTENT_KEY = "dhiti.li.intent";
function loadIntents() {
  try { const v = JSON.parse(localStorage.getItem(INTENT_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
function storeIntents(map) {
  try { localStorage.setItem(INTENT_KEY, JSON.stringify(map)); } catch { /* private mode */ }
}

export function DataProvider({ backend, user, children }) {
  const [savedCopies, setSavedCopies] = useState(loadSaved);
  const [liIntents, setLiIntents] = useState(loadIntents);
  const intentsRef = useRef(liIntents);
  intentsRef.current = liIntents;
  const setIntent = useCallback((postId, value) => setLiIntents((m) => {
    const next = { ...m };
    if (value) next[postId] = value; else delete next[postId];
    storeIntents(next);
    return next;
  }), []);
  // Owner decisions that wait for the Undo window before they are written (lessons, rejected guide changes).
  const deferred = useRef(new Map());
  const toast = useToast();
  const [data, setData] = useState(EMPTY);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState(null);
  const [live, setLive] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  // A background refresh that failed after the first successful load: { at: Date, message }. Cleared by the next
  // successful load. The shell shows "Offline · last synced …" instead of the green Live dot while it is set.
  const [syncError, setSyncError] = useState(null);
  const pending = useRef(new Map()); // item id -> in-flight mutation count
  const pendingSocial = useRef(new Map()); // social post id -> in-flight write count
  const assetTimers = useRef(new Map());
  const email = user?.email || "team";

  const itemsRef = useRef(new Map()); // item id -> last known status (to notice a reel coming back from rendering)
  const liveRef = useRef(false);
  liveRef.current = live;
  const statusRef = useRef(status);
  statusRef.current = status;
  const load = useCallback(async ({ silent } = {}) => {
    try {
      // While realtime is connected it keeps asset rows fresh, so silent polls skip the (large) asset table.
      const fresh = await backend.fetchAll({ withAssets: !(silent && liveRef.current) });
      setData((prev) => {
        // Keep optimistic local copies of rows that still have a mutation in flight.
        const items = fresh.items.map((r) => (pending.current.get(r.id) ? prev.items.find((p) => p.id === r.id) || r : r));
        // A failed optional read keeps what was already on screen (it is stale, not gone).
        const keep = (k) => (fresh[k] == null ? prev[k] : fresh[k]);
        return {
          ...fresh, assets: fresh.assets ?? prev.assets, items, socialPosts: keep("socialPosts") ?? [], linkedin: fresh.linkedinFailed ? prev.linkedin : fresh.linkedin ?? null,
          lessons: keep("lessons"), proposals: keep("proposals"), scorecards: keep("scorecards"), storage: keep("storage"),
        };
      });
      setStatus("ready");
      setError(null);
      setSyncError(null);
      setLastSync(new Date());
    } catch (e) {
      const failure = { at: new Date(), message: e?.message || "Request failed" };
      if (silent) { setSyncError(failure); return; }
      setError(e);
      // After the first load the data on screen is still valid (just stale): keep it, flag the shell as offline.
      if (statusRef.current === "ready") setSyncError(failure);
      else setStatus("error");
    }
  }, [backend]);

  // Every download button reports failures here instead of throwing into its click handler.
  useEffect(() => {
    setDownloadErrorHandler((e, name) => toast({ tone: "danger", title: "Couldn't download", description: `${name}: ${e?.message || "the file is unavailable"}` }));
    return () => setDownloadErrorHandler(null);
  }, [toast]);

  // Initial load, realtime, 30 s poll fallback, refresh on focus.
  useEffect(() => {
    load();
    const refreshAssets = (itemId) => {
      clearTimeout(assetTimers.current.get(itemId));
      assetTimers.current.set(itemId, setTimeout(async () => {
        try {
          const rows = await backend.fetchAssets(itemId);
          setData((d) => ({ ...d, assets: [...d.assets.filter((a) => a.content_item_id !== itemId), ...rows] }));
        } catch { /* next poll will catch up */ }
      }, 400));
    };
    const unsub = backend.subscribe(({ table, eventType, row, old }) => {
      if (table === "assets") {
        // Asset rows change in sets (a new version swaps all of them): refetch that item's rows once, debounced.
        const itemId = row?.content_item_id || old?.content_item_id;
        if (itemId) refreshAssets(itemId);
        else if (eventType === "DELETE" && old?.id) setData((d) => ({ ...d, assets: d.assets.filter((a) => a.id !== old.id) }));
        setLastSync(new Date());
        return;
      }
      if (table === "linkedin_connection") {
        if (row) setData((d) => ({ ...d, linkedin: { ...(d.linkedin || {}), ...row } }));
        setLastSync(new Date());
        return;
      }
      const key = TABLE_KEY[table];
      if (!key) return;
      if (table === "content_items" && row && row.type === "video" && row.status === "pending_review" && itemsRef.current.get(row.id) === "awaiting_voiceover") {
        toast({ tone: "ok", title: "Your reel is ready", description: "Your voice is on it. Take a look." });
      }
      setData((d) => {
        if (eventType === "DELETE") return { ...d, [key]: d[key].filter((r) => r.id !== old?.id) };
        if (!row) return d;
        if (key === "items" && pending.current.get(row.id)) return d;
        if (key === "socialPosts" && pendingSocial.current.get(row.id)) return d;
        return { ...d, [key]: upsert(d[key], row, key) };
      });
      if (table === "content_items" && row) refreshAssets(row.id);
      setLastSync(new Date());
    }, setLive);
    const poll = setInterval(() => { if (document.visibilityState === "visible") load({ silent: true }); }, POLL_MS);
    const onFocus = () => load({ silent: true });
    window.addEventListener("focus", onFocus);
    return () => { unsub?.(); clearInterval(poll); window.removeEventListener("focus", onFocus); };
  }, [backend, load, toast]);

  // ---- low-level mutators -------------------------------------------------------------------------
  const setItemLocal = useCallback((id, patch) =>
    setData((d) => ({ ...d, items: d.items.map((r) => (r.id === id ? { ...r, ...patch } : r)) })), []);

  const writeItem = useCallback(async (item, patch) => {
    pending.current.set(item.id, (pending.current.get(item.id) || 0) + 1);
    setItemLocal(item.id, patch);
    try {
      const row = await backend.updateItem(item.id, patch);
      setItemLocal(item.id, row);
      return row;
    } finally {
      const n = (pending.current.get(item.id) || 1) - 1;
      n ? pending.current.set(item.id, n) : pending.current.delete(item.id);
    }
  }, [backend, setItemLocal]);

  /** Optimistic update with automatic revert on failure. */
  const mutateItem = useCallback(async (item, patch, { errorTitle = "Couldn't save" } = {}) => {
    const prev = Object.fromEntries(Object.keys(patch).map((k) => [k, item[k] ?? null]));
    try {
      return await writeItem(item, patch);
    } catch (e) {
      setItemLocal(item.id, prev);
      toast({ tone: "danger", title: errorTitle, description: e.message });
      throw e;
    }
  }, [writeItem, setItemLocal, toast]);

  const insertJob = useCallback(async (kind, payload) => {
    const row = await backend.insertJob(kind, payload, email);
    setData((d) => ({ ...d, jobs: upsert(d.jobs, row, "jobs") }));
    return row;
  }, [backend, email]);

  /** Optimistic social_posts update (RLS + the guard trigger); reverts and explains on failure. */
  const socialRef = useRef([]);
  socialRef.current = data.socialPosts;
  // What the messages after a button may say about the jobs (lib/truth.js): always the newest rows.
  const factsRef = useRef(null);
  factsRef.current = { ...data, status };
  const writeSocial = useCallback(async (post, patch, { errorTitle = "Couldn't save the LinkedIn post", quiet } = {}) => {
    const setLocal = (p) => setData((d) => ({ ...d, socialPosts: d.socialPosts.map((r) => (r.id === post.id ? { ...r, ...p } : r)) }));
    const prev = Object.fromEntries(Object.keys(patch).map((k) => [k, post[k] ?? null]));
    pendingSocial.current.set(post.id, (pendingSocial.current.get(post.id) || 0) + 1);
    setLocal(patch);
    try {
      const row = await backend.updateSocialPost(post.id, patch);
      setLocal(row);
      return row;
    } catch (e) {
      setLocal(prev);
      const m = String(e?.message || "");
      const first = m.match(/approve the (\w+) first/i);
      if (!quiet && /record your voice first/i.test(m)) toast({ tone: "danger", title: "Record your voice first.", description: "This post can't be approved until the reel has your voice." });
      else if (!quiet) toast({ tone: "danger", title: errorTitle, description: first ? `Approve the ${FORMAT_LABEL[first[1]]?.toLowerCase() || first[1]} first.` : m || "Try again." });
      throw e;
    } finally {
      const n = (pendingSocial.current.get(post.id) || 1) - 1;
      n ? pendingSocial.current.set(post.id, n) : pendingSocial.current.delete(post.id);
    }
  }, [backend, toast]);

  // ---- actions ---------------------------------------------------------------------------------------
  const undoable = useCallback((item, patch, toastOpts, { after, onUndo } = {}) => {
    const prev = Object.fromEntries(Object.keys(patch).map((k) => [k, item[k] ?? null]));
    const p = mutateItem(item, patch).then((row) => (row && after ? after(row).then(() => row) : row)).catch(() => null);
    toast({
      ...toastOpts,
      duration: UNDO_MS,
      action: {
        label: "Undo",
        onClick: async () => {
          await p;
          await mutateItem({ ...item, ...patch }, prev, { errorTitle: "Couldn't undo" }).catch(() => {});
          if (onUndo) await onUndo().catch(() => {});
          toast({ title: "Undone", tone: "neutral", duration: 2200, group: "undone", groupTitle: () => "Undone" });
        },
      },
    });
    return p;
  }, [mutateItem, toast]);

  const actions = useMemo(() => ({
    /** Full reload; from the error screen it shows the loading skeletons again until it settles. */
    reload: async () => {
      setStatus((s) => (s === "error" ? "loading" : s));
      await load();
    },

    /**
     * Approve. For a blog: optional publish time, and `social` = {post, format, caption, first_comment, creativeId} to
     * also approve its LinkedIn post (a carousel or graphic it posts is approved too: the owner looked at every page of
     * it in the post preview). Undo puts back the blog, the LinkedIn post and that creative.
     */
    approve(item, { scheduledFor, social, socialLater } = {}) {
      const patch = { status: "approved", approved_at: new Date().toISOString(), approved_by: email };
      if (item.type === "blog" && scheduledFor !== undefined) patch.scheduled_for = scheduledFor;
      const when = item.type === "blog" ? (patch.scheduled_for ?? item.scheduled_for) : null;
      const label = TYPE_META[item.type]?.label || "It";
      // A carousel the owner said yes to when approving its blog: its Approve also approves the LinkedIn post.
      const intentEntry = item.type !== "blog" ? Object.entries(intentsRef.current).find(([, v]) => v?.creativeId === item.id) : null;
      const intentPost = intentEntry ? socialRef.current.find((p) => p.id === intentEntry[0] && p.status === "pending_review") : null;
      const postToApprove = social?.post ? { post: social.post, values: social } : intentPost ? { post: intentPost, values: intentEntry[1] } : null;
      let socialDone = null;
      const after = async () => {
        if (socialLater?.post) setIntent(socialLater.post.id, { format: socialLater.format, caption: socialLater.caption, first_comment: socialLater.first_comment, creativeId: socialLater.creativeId, blogId: item.id, at: new Date().toISOString() });
        if (intentEntry) setIntent(intentEntry[0], null);
        if (!postToApprove) return;
        try {
          socialDone = await actions.approveSocial(postToApprove.post, postToApprove.values, { quiet: false });
        } catch { /* toast shown */ }
      };
      const onUndo = async () => {
        if (socialLater?.post) setIntent(socialLater.post.id, null);
        if (intentEntry) setIntent(intentEntry[0], intentEntry[1]);
        if (!socialDone) return;
        await writeSocial(socialDone.row, { status: "pending_review" }, { quiet: true });
        if (socialDone.creative) await mutateItem(socialDone.creative, { status: "pending_review", approved_at: null, approved_by: null }, { errorTitle: "Couldn't undo" });
      };
      const plural = (TYPE_META[item.type]?.plural || "Pieces").toLowerCase();
      // Where the piece goes next, in words that fit on one phone line (critique 2 #11). "To post" never breaks.
      const posts = new Map();
      for (const p of socialRef.current) if (p.status !== "cancelled" && !posts.has(p.blog_item_id)) posts.set(p.blog_item_id, p);
      const auto = item.type !== "blog" && autoPostOf(item, posts, itemsRef.list || []);
      const where = (n) => (intentPost ? "The LinkedIn post is approved too." : auto ? afterLive(factsRef.current) : `Find ${n === 1 ? "it" : "them"} in To\u00a0post.`);
      return undoable(item, patch, {
        tone: "ok",
        title: `${label} approved`,
        // Two approvals of the same kind in a row merge into one toast with one Undo (critique 1 #10).
        ...(item.type !== "blog" ? { group: `approved-${item.type}`, groupTitle: (n) => `${n} ${plural} approved`, groupDescription: (n) => where(n) } : {}),
        description: item.type === "blog"
          ? `${when && new Date(when) > new Date() ? afterDate(factsRef.current, formatDateTime(when)) : afterDue(factsRef.current)}${social?.post ? ` ${afterLive(factsRef.current)}` : socialLater?.post ? " The LinkedIn post waits until you approve the carousel." : ""}`
          : where(1),
      }, { after, onUndo });
    },

    /**
     * Approve the LinkedIn post of a blog. A carousel or graphic it posts that still waits for review is approved too
     * (the same item the preview showed: `creativeId`, else the formatOptions pick). A reel is never approved here.
     * The caption, first comment and format are always sent exactly as shown, so the database approves what the
     * owner saw even if the row changed since the screen loaded. Returns { row, creative } (creative = the item this
     * call approved, or null).
     */
    async approveSocial(post, { format, caption, first_comment, creativeId } = {}, opts = {}) {
      const fmt = format || post.format;
      const blog = itemsRef.list.find((i) => i.id === post.blog_item_id);
      const pick = creativeId ? itemsRef.list.find((i) => i.id === creativeId) : blog ? formatOptions(blog, itemsRef.list).find((o) => o.format === fmt)?.item : null;
      let creative = null;
      if (pick && pick.type === fmt && fmt !== "video" && pick.status === "pending_review") {
        await mutateItem(pick, { status: "approved", approved_at: new Date().toISOString(), approved_by: email });
        creative = { ...pick, status: "approved" };
      }
      const patch = { status: "approved", format: fmt, caption: caption ?? post.caption, first_comment: first_comment ?? post.first_comment };
      try {
        const row = await writeSocial(post, patch, { errorTitle: "Couldn't approve the LinkedIn post", ...opts });
        if (intentsRef.current[post.id]) setIntent(post.id, null);
        return { row, creative };
      } catch (e) {
        if (creative) await mutateItem(creative, { status: "pending_review", approved_at: null, approved_by: null }).catch(() => {});
        throw e;
      }
    },

    async unapprove(item) {
      await mutateItem(item, { status: "pending_review", approved_at: null, approved_by: null });
      toast({ tone: "neutral", title: "Approval undone", description: "It's back in Review.", duration: 2600 });
    },

    reject(item) {
      return undoable(item, { status: "rejected" }, { tone: "neutral", title: "Not used", description: "It won't go live or be posted." });
    },

    async requestChanges(item, feedback) {
      const text = feedback.trim();
      await mutateItem(item, { status: "changes_requested", feedback: text });
      try {
        await insertJob("regenerate", { content_item_id: item.id, feedback: text });
        toast({ tone: "neutral", title: "Sent back", description: afterSentBack(factsRef.current) });
      } catch (e) {
        toast({ tone: "danger", title: "Your note is saved, but the fix didn't start", description: e.message });
      }
    },

    async publishNow(item) {
      // Same gate as Approve: only a blog waiting for review with every fact checked can be approved this way.
      if (item.status !== "approved" && item.status !== "published" && (item.status !== "pending_review" || !factsClear(item.body))) {
        toast({ tone: "neutral", title: "Not yet", description: "Approve it first, so you can check the facts." });
        return;
      }
      if (item.status !== "approved" && item.status !== "published") {
        await mutateItem(item, { status: "approved", approved_at: new Date().toISOString(), approved_by: email, scheduled_for: new Date().toISOString() });
      }
      try {
        await insertJob("publish_now", { content_item_id: item.id });
        toast({ tone: "ok", title: "Waiting for the publisher", description: afterDue(factsRef.current) });
      } catch (e) {
        toast({ tone: "danger", title: "Couldn't put it live", description: e.message });
      }
    },

    /* ---- LinkedIn posts ---- */
    async saveSocial(post, patch) {
      await writeSocial(post, patch);
      toast({ tone: "ok", title: "LinkedIn post saved", duration: 2200 });
    },
    async unapproveSocial(post) {
      await writeSocial(post, { status: "pending_review" });
      toast({ tone: "neutral", title: "Won't post yet", description: "Approve it again when you're ready.", duration: 2600 });
    },
    async cancelSocial(post) {
      await writeSocial(post, { status: "cancelled" });
      setIntent(post.id, null);
      toast({ tone: "neutral", title: "Won't post on LinkedIn", description: "The blog itself does not change.", duration: 2800 });
    },
    async retrySocial(post) {
      await writeSocial(post, { status: "approved" });
      toast({ tone: "ok", title: "Trying again", description: "It goes out on LinkedIn in a few minutes.", duration: 2800 });
    },
    async publishSocialNow(post) {
      try {
        const r = await backend.linkedin("publish_now", { body: { social_post_id: post.id } });
        setData((d) => ({ ...d, socialPosts: d.socialPosts.map((x) => (x.id === post.id ? { ...x, ...r } : x)) }));
        toast({ tone: "ok", title: "Posting on LinkedIn now", description: "It shows up on the Dhiti Services page in a minute or two." });
      } catch (e) {
        toast({ tone: e?.code === "BLOG_NOT_LIVE" ? "neutral" : "danger", title: e?.code === "BLOG_NOT_LIVE" ? "Not yet" : "Couldn't post", description: friendlyError(e) });
      }
    },
    async retryComment(post) {
      try {
        const r = await backend.linkedin("retry_comment", { body: { social_post_id: post.id } });
        setData((d) => ({ ...d, socialPosts: d.socialPosts.map((x) => (x.id === post.id ? { ...x, ...r } : x)) }));
        toast({ tone: "ok", title: "Sending the comment again", duration: 2600 });
      } catch (e) {
        toast({ tone: "danger", title: "Couldn't send the comment", description: friendlyError(e) });
      }
    },

    /* ---- LinkedIn connection (Settings) ---- */
    linkedinStatus: () => backend.linkedin("status", { method: "GET" }),
    /** Sends the keys straight to the linkedin function. The caller clears its fields right after. */
    linkedinSaveApp: (clientId, clientSecret) => backend.linkedin("save_app", { body: { client_id: clientId, client_secret: clientSecret } }),
    async linkedinConnect() {
      const r = await backend.linkedin("oauth/start", { body: {} });
      const url = String(r?.authorize_url || "");
      // Top-level navigation only to LinkedIn's consent page (or the demo's own callback).
      if (!/^https:\/\/www\.linkedin\.com\/oauth\/v2\/authorization\?/.test(url) && !(backend.kind === "demo" && url.startsWith(window.location.origin))) {
        throw Object.assign(new Error("LinkedIn sent back an unexpected link. Nothing was opened."), { code: "BAD_URL" });
      }
      window.location.assign(url);
    },
    linkedinSelectOrg: (orgUrn) => backend.linkedin("select_org", { body: { org_urn: orgUrn } }),
    linkedinDisconnect: (forgetApp) => backend.linkedin("disconnect", { body: forgetApp ? { forget_app: true } : {} }),
    async linkedinPause(paused) {
      const row = await backend.setLinkedinPaused(paused);
      setData((d) => ({ ...d, linkedin: { ...(d.linkedin || {}), ...row } }));
      toast({ tone: "neutral", title: paused ? "LinkedIn posting paused" : "LinkedIn posting is on again", duration: 2400 });
      return row;
    },

    /**
     * The owner's edit of a blog's text. v5.1 D6: the dashboard may not write content_items.body; the engine
     * function (owner_save_blog) saves it, re-runs the fact check and stamps it only when it passes.
     */
    async saveBlog(item, { title, description, markdown, wordCount }) {
      pending.current.set(item.id, (pending.current.get(item.id) || 0) + 1);
      try {
        const row = await backend.engine("owner_save_blog", {
          content_item_id: item.id, title, description, markdown, word_count: wordCount, expect_updated_at: item.updated_at,
        });
        if (row) setItemLocal(item.id, row);
        toast({ tone: "ok", title: "Changes saved", duration: 2400 });
        return row;
      } catch (e) {
        toast({ tone: "danger", title: "Couldn't save your changes", description: e.message });
        throw e;
      } finally {
        const n = (pending.current.get(item.id) || 1) - 1;
        n ? pending.current.set(item.id, n) : pending.current.delete(item.id);
      }
    },

    async reschedule(item, scheduledFor) {
      await mutateItem(item, { scheduled_for: scheduledFor });
      toast({ tone: "ok", title: "New time saved", description: afterDate(factsRef.current, formatDateTime(scheduledFor)), duration: 3000 });
    },

    markPosted(item, url) {
      const patch = { status: "published", published_at: new Date().toISOString(), published_url: url?.trim() || null };
      return undoable(item, patch, { tone: "info", title: "Marked as posted", description: "You'll find it in Live." });
    },

    async skipTopic(topic) {
      const prev = topic.status;
      const apply = (status) => setData((d) => ({ ...d, topics: d.topics.map((t) => (t.id === topic.id ? { ...t, status } : t)) }));
      apply("skipped");
      try {
        await backend.updateTopic(topic.id, { status: "skipped" });
      } catch (e) {
        apply(prev);
        toast({ tone: "danger", title: "Couldn't skip it", description: e.message });
        return;
      }
      toast({
        tone: "neutral", title: "Skipped", description: topic.title, duration: UNDO_MS,
        action: { label: "Undo", onClick: async () => { apply(prev); await backend.updateTopic(topic.id, { status: prev }).catch(() => {}); } },
      });
    },

    async restoreTopic(topic, status = "planned") {
      const prev = topic.status;
      const apply = (s) => setData((d) => ({ ...d, topics: d.topics.map((t) => (t.id === topic.id ? { ...t, status: s } : t)) }));
      apply(status);
      try {
        await backend.updateTopic(topic.id, { status });
        toast({ tone: "ok", title: "Brought back", description: topic.title, duration: 2600 });
      } catch (e) {
        apply(prev);
        toast({ tone: "danger", title: "Couldn't bring it back", description: e.message });
      }
    },

    async runWeekly() {
      try {
        await insertJob("run_weekly", { source: "dashboard" });
        toast({ tone: "ok", title: "Asked for new blogs", description: afterWriting(factsRef.current) });
      } catch (e) {
        toast({ tone: "danger", title: "Couldn't start", description: e.message });
      }
    },

    /**
     * Saves only `changes`, merged into the settings row read fresh from the server ({...current, ...changes}), so
     * keys this screen does not show (storage_sweep_live, require_email_code, future keys) are never dropped.
     */
    async saveSettings(changes, { quiet } = {}) {
      const prev = data.settings;
      setData((d) => ({ ...d, settings: { ...d.settings, ...changes } }));
      try {
        const current = (await backend.fetchSettings()) || {};
        const row = await backend.updateSettings({ ...current, ...changes });
        setData((d) => ({ ...d, settings: row.data }));
        if (!quiet) toast({ tone: "ok", title: "Settings saved", description: "Studio uses them from the next batch of blogs.", duration: 2600 });
        return row.data;
      } catch (e) {
        setData((d) => ({ ...d, settings: prev }));
        toast({ tone: "danger", title: "Couldn't save settings", description: e.message });
        throw e;
      }
    },

    /** D4: the owner's one switch for automatic clean-up (settings.data.storage_sweep_live). */
    async setAutoCleanup(on) {
      await actions.saveSettings({ storage_sweep_live: !!on }, { quiet: true });
      toast(on
        ? { tone: "ok", title: "Automatic clean-up is on.", duration: 3200 }
        : { tone: "neutral", title: "Automatic clean-up is off.", description: "Nothing is deleted by itself.", duration: 3200 });
    },

    fetchRunLog: (id) => backend.fetchRunLog(id),

    /** Upload one file to library/<uuid>/<file> and create its library_assets row. opts.onProgress(0..1). */
    async uploadLibrary(file, { kind, mime, title, notes = "", tags = [], contentItemId = null, onProgress, signal } = {}) {
      const type = mime || file.type || "application/octet-stream";
      const path = await backend.uploadLibraryFile(file, { mime: type, onProgress, signal });
      let row;
      try {
        row = await backend.insertLibrary({
          kind, storage_path: path, mime: type, title: (title || file.name).slice(0, 200), notes, tags,
          content_item_id: contentItemId, uploaded_by: email,
        });
      } catch (e) {
        // The file is stored but has no row: remove it so the bucket never collects orphans.
        await backend.removeLibraryFile?.(path).catch(() => {});
        throw e;
      }
      setData((d) => ({ ...d, library: upsert(d.library, row, "library") }));
      return row;
    },

    async updateLibrary(row, patch) {
      setData((d) => ({ ...d, library: d.library.map((r) => (r.id === row.id ? { ...r, ...patch } : r)) }));
      try {
        const fresh = await backend.updateLibrary(row.id, patch);
        setData((d) => ({ ...d, library: upsert(d.library, fresh, "library") }));
        return fresh;
      } catch (e) {
        setData((d) => ({ ...d, library: upsert(d.library, row, "library") }));
        toast({ tone: "danger", title: "Couldn't save", description: e.message });
        throw e;
      }
    },

    /** Queue the reel re-render with a voiceover that is already in the library (render_video job). */
    async renderWithVoiceover(item, libraryRow) {
      const busy = data.jobs.find((j) => j.kind === "render_video" && j.payload?.content_item_id === item.id && (j.status === "queued" || j.status === "running"));
      if (busy) throw new Error("Your voice is already being added to this reel.");
      if (item.status !== "awaiting_voiceover") throw new Error("This reel doesn't need your voice any more.");
      const job = await insertJob("render_video", { content_item_id: item.id, library_asset_id: libraryRow.id });
      toast({ tone: "ok", title: "Voice added", description: afterVoice(factsRef.current) });
      return job;
    },

    /** Upload a recording for a reel (library row kind voiceover, linked to the item), then queue the render. */
    async uploadVoiceover(item, file, { mime, title, onProgress } = {}) {
      const row = await actions.uploadLibrary(file, {
        kind: "voiceover", mime, title: title || file.name.replace(/\.[^.]+$/, ""), contentItemId: item.id, tags: ["voiceover"], onProgress,
      });
      await actions.renderWithVoiceover(item, row);
      return row;
    },

    async deleteLibrary(row) {
      const rendering = data.jobs.some((j) => j.kind === "render_video" && j.payload?.library_asset_id === row.id && (j.status === "queued" || j.status === "running"));
      if (rendering) {
        toast({ tone: "warn", title: "This recording is in use right now", description: "Delete it after the reel is ready." });
        return;
      }
      setData((d) => ({ ...d, library: d.library.filter((r) => r.id !== row.id) }));
      try {
        await backend.deleteLibrary(row);
        toast({ tone: "neutral", title: "Removed from library", duration: 2400 });
      } catch (e) {
        setData((d) => ({ ...d, library: upsert(d.library, row, "library") }));
        toast({ tone: "danger", title: "Couldn't remove", description: e.message });
      }
    },

    /* ---- v5.1: lessons (D1), guide changes, saved copies, delete files ---- */
    /**
     * Change a lesson's status with an Undo toast. Suggested lessons (candidate) are only written after the Undo
     * window (the database lets the owner move a lesson to active or retired, never back to candidate).
     */
    setLessonStatus(lesson, status) {
      const prevStatus = lesson.status;
      const apply = (st) => setData((d) => ({ ...d, lessons: (d.lessons || []).map((l) => (l.id === lesson.id ? { ...l, status: st } : l)) }));
      const write = async () => {
        try {
          const row = await backend.setLessonStatus(lesson.id, status);
          setData((d) => ({ ...d, lessons: (d.lessons || []).map((l) => (l.id === lesson.id ? { ...l, ...row } : l)) }));
        } catch (e) {
          apply(prevStatus);
          toast({ tone: "danger", title: "Couldn't save", description: e.message });
        }
      };
      const words = prevStatus === "candidate"
        ? (status === "active" ? { title: "Lesson confirmed.", description: "Studio follows it from now on." } : { title: "Lesson dismissed." })
        : status === "retired" ? { title: "Studio stops following this lesson." } : { title: "Studio follows this lesson again." };
      apply(status);
      if (prevStatus === "candidate") {
        const key = `lesson:${lesson.id}`;
        clearTimeout(deferred.current.get(key)?.t);
        deferred.current.set(key, { t: setTimeout(() => { deferred.current.delete(key); write(); }, UNDO_MS), run: write });
        toast({ tone: status === "active" ? "ok" : "neutral", ...words, duration: UNDO_MS, action: { label: "Undo", onClick: () => { clearTimeout(deferred.current.get(key)?.t); deferred.current.delete(key); apply(prevStatus); } } });
        return Promise.resolve();
      }
      const p = write();
      toast({ tone: "neutral", ...words, duration: UNDO_MS, action: { label: "Undo", onClick: async () => { await p; apply(prevStatus); try { await backend.setLessonStatus(lesson.id, prevStatus); } catch (e) { toast({ tone: "danger", title: "Couldn't undo", description: e.message }); } } } });
      return p;
    },

    /** Approve (after the confirm) or reject (no confirm, Undo for 6 s, written after that) a guide change. */
    async decideProposal(proposal, status) {
      const apply = (row) => setData((d) => ({ ...d, proposals: (d.proposals || []).map((p) => (p.id === proposal.id ? { ...p, ...row } : p)) }));
      // The suggested lessons this change is based on were not asked separately (critique 2 #7): the owner's answer
      // to the change is their answer to those lessons too (yes: follow it; no thanks: not used).
      const linked = (data.lessons || []).filter((l) => l.status === "candidate" && (proposal.lesson_ids || []).includes(l.id));
      const lessonStatus = status === "approved" ? "active" : "retired";
      const applyLessons = (st) => linked.length && setData((d) => ({ ...d, lessons: (d.lessons || []).map((x) => (linked.some((l) => l.id === x.id) ? { ...x, status: st } : x)) }));
      const writeLessons = async () => {
        for (const l of linked) {
          try {
            const row = await backend.setLessonStatus(l.id, lessonStatus);
            setData((d) => ({ ...d, lessons: (d.lessons || []).map((x) => (x.id === l.id ? { ...x, ...row } : x)) }));
          } catch { /* the lesson stays suggested and shows up in the list on its own */ }
        }
      };
      const write = async () => {
        try {
          const row = await backend.decideProposal(proposal.id, status);
          apply(row);
          await writeLessons();
          return row;
        } catch (e) {
          apply({ status: "pending", decided_at: null });
          applyLessons("candidate");
          toast({ tone: "danger", title: status === "approved" ? "Couldn't approve" : "Couldn't reject", description: e.message });
          if (e?.code === "STALE") load({ silent: true });
          throw e;
        }
      };
      if (status === "rejected") {
        const key = `proposal:${proposal.id}`;
        apply({ status: "rejected", decided_at: new Date().toISOString() });
        applyLessons(lessonStatus);
        deferred.current.set(key, { t: setTimeout(() => { deferred.current.delete(key); write().catch(() => {}); }, UNDO_MS), run: () => write().catch(() => {}) });
        toast({ tone: "neutral", title: "Change rejected.", description: "The guide stays as it is.", duration: UNDO_MS, action: { label: "Undo", onClick: () => { clearTimeout(deferred.current.get(key)?.t); deferred.current.delete(key); apply({ status: "pending", decided_at: null }); applyLessons("candidate"); } } });
        return null;
      }
      applyLessons(lessonStatus);
      const row = await write();
      toast({ tone: "ok", title: "Change approved", description: "It is added to the guide at the next writing run." });
      return row;
    },

    /** Measured size of an item's stored files ({bytes, files}), for the Live list (critique 2 #9). */
    itemBytes: (item) => (backend.itemBytes ? backend.itemBytes(item.id) : Promise.resolve(null)),

    /** The stored files of a posted item, each with a 10-minute download link: [{path, bytes, signed_download_url}]. */
    mediaList: (item) => backend.engine("owner_media_list", { content_item_id: item.id }),

    /** Mark one file of an item as saved (its download or share started without an error). */
    markSaved(item, path) {
      setSavedCopies((m) => {
        const cur = m[item.id] || { paths: new Set(), at: null };
        const next = { ...m, [item.id]: { paths: new Set([...cur.paths, path]), at: new Date().toISOString() } };
        storeSaved(next);
        return next;
      });
    },

    /** Deletes exactly the files the owner saw in the list. The item keeps its text, captions and links. */
    async removeMedia(item, paths) {
      const r = await backend.engine("owner_remove_media", { content_item_id: item.id, confirm_paths: paths });
      const at = r?.media_removed_at || new Date().toISOString();
      setItemLocal(item.id, { media_removed_at: at });
      setSavedCopies((m) => { const next = { ...m }; delete next[item.id]; storeSaved(next); return next; });
      toast({ tone: "ok", title: `Files deleted. ${mb(r?.bytes || 0)} freed.` });
      return r;
    },
  }), [backend, data.settings, data.jobs, data.lessons, email, insertJob, load, mutateItem, setIntent, setItemLocal, toast, undoable, writeSocial]); // eslint-disable-line react-hooks/exhaustive-deps

  // A decision still inside its Undo window is written before the page goes away.
  useEffect(() => {
    const flush = () => { for (const [k, v] of deferred.current) { clearTimeout(v.t); deferred.current.delete(k); v.run(); } };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []);

  useEffect(() => { itemsRef.current = new Map(data.items.map((i) => [i.id, i.status])); }, [data.items]);
  itemsRef.list = data.items;

  // ---- derived ------------------------------------------------------------------------------------------
  const derived = useMemo(() => {
    const topicById = new Map(data.topics.map((t) => [t.id, t]));
    const itemById = new Map(data.items.map((i) => [i.id, i]));
    // v6: formats the owner paused (settings.formats_paused: "video" | "graphic" | "carousel"). Their pieces never
    // count as needing the owner, and their make / voice / upload buttons are hidden. Blogs are never paused here.
    const paused = new Set((Array.isArray(data.settings?.formats_paused) ? data.settings.formats_paused : []).filter((t) => t !== "blog"));
    const isPaused = (type) => paused.has(type);
    // Review holds pieces to read and reels that need the owner's voice (not while the voice is being added).
    const reviewItems = data.items.filter((i) => !paused.has(i.type) && (i.status === "pending_review" || (i.status === "awaiting_voiceover" && voiceoverState(i, data.jobs).state !== "rendering")));
    const reviewCount = reviewItems.length;
    const activeJobs = data.jobs.filter((j) => j.status === "queued" || j.status === "running");
    // The LinkedIn post of each blog: the newest row that is not cancelled (one active row per blog).
    const socialByBlog = new Map();
    for (const p of data.socialPosts) if (p.status !== "cancelled" && !socialByBlog.has(p.blog_item_id)) socialByBlog.set(p.blog_item_id, p);
    // To post (by hand): approved creatives that LinkedIn does not post by itself. A creative whose blog already has a
    // LinkedIn post is optional (a second post) and is not counted in the badge (critique 1 #11).
    const readyCount = data.items.filter((i) => i.type !== "blog" && !paused.has(i.type) && i.status === "approved" && !autoPostOf(i, socialByBlog, data.items) && !otherPostOf(i, socialByBlog, data.items)).length;
    // Files of an item whose media the owner removed are gone from storage: never try to show or download them.
    const removed = new Set(data.items.filter((i) => i.media_removed_at).map((i) => i.id));
    const assets = removed.size ? data.assets.filter((a) => !removed.has(a.content_item_id)) : data.assets;
    // Suggestions from your reviews (critique 2 #7): pending guide changes and suggested lessons in one list. A
    // suggested lesson that a pending guide change is based on is not asked twice: the guide change carries it.
    const pendingProposals = (data.proposals || []).filter((p) => p.status === "pending");
    const carried = new Set(pendingProposals.flatMap((p) => p.lesson_ids || []));
    const candidates = (data.lessons || []).filter((l) => l.status === "candidate" && !carried.has(l.id));
    const proposalCount = pendingProposals.length;
    const candidateCount = candidates.length;
    // A LinkedIn post the owner already said yes to, waiting for its carousel's own Approve (liIntents).
    const waitsForCreative = (p) => {
      const intent = liIntents[p.id];
      return !!intent && itemById.get(intent.creativeId)?.status === "pending_review";
    };
    // LinkedIn posts that wait for the owner's OK: the blog is approved or live, and the post is not waiting for a voice.
    const postsToOk = data.socialPosts.filter((p) => p.status === "pending_review" && !p.needs_voiceover && !waitsForCreative(p)
      && ["approved", "published"].includes(itemById.get(p.blog_item_id)?.status));
    const guidesCount = proposalCount + candidateCount;
    // The one "needs you" number (UI-SPEC principle 2), shown on Today and in the window title.
    const needsYou = reviewCount + postsToOk.length + guidesCount;
    return { paused, isPaused, topicById, itemById, reviewItems, reviewCount, readyCount, activeJobs, socialByBlog, assets, proposalCount, candidateCount, guidesCount, postsToOk, needsYou, liIntents, waitsForCreative, jobLabel: (k) => JOB_KIND[k] || k };
  }, [data, liIntents]);

  const value = useMemo(() => ({ ...data, ...derived, savedCopies, status, error, syncError, live, lastSync, actions, user, backend }),
    [data, derived, savedCopies, status, error, syncError, live, lastSync, actions, user, backend]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}
