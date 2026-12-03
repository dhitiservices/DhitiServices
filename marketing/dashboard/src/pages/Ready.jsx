import { useMemo, useState } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import { Send, Download, Eye, PackageOpen, Linkedin, Info } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Button, CopyButton, Skeleton, EmptyState, Card, Chip, cx } from "../components/ui.jsx";
import { PostedSheet } from "../components/ReviewSheets.jsx";
import { ItemThumb } from "../components/ItemBits.jsx";
import { TYPE_META, assetsFor, captionOf, byType, graphicKind, itemTitle, pausedText } from "../lib/model.js";
import { downloadMany, downloadName } from "../lib/media.js";
import { formatDate, dateOnly, relative } from "../lib/format.js";
import { autoPostOf, otherPostOf, socialStatus, FORMAT_LABEL } from "../lib/linkedin.js";
import { spring } from "../lib/motion.js";

function filesFor(assets, item, base) {
  const list = assetsFor(assets, item.id);
  return list.map((a, i) => {
    const suffix = a.kind === "carousel_slide" ? `slide-${(a.position ?? i) + 1}` : a.kind === "carousel_pdf" ? "carousel" : a.kind === "graphic" ? (a.width && a.height && a.width > a.height ? "landscape" : "square") : a.kind === "video" ? "reel" : a.kind === "video_poster" ? "reel-cover" : a.kind;
    return { path: a.storage_path, name: downloadName(base, a, suffix) };
  });
}

export default function Ready() {
  const d = useData();
  const loading = d.status === "loading";
  const [posting, setPosting] = useState(null);
  // v6: paused formats (settings.formats_paused) are not offered for posting and never ask for a voice here.
  const approved = useMemo(() => d.items.filter((i) => i.type !== "blog" && !d.paused?.has(i.type) && i.status === "approved").sort(byType), [d.items, d.paused]);
  // LinkedIn posts these by itself after the blog is live: never offer them for posting by hand (no double posts).
  const auto = useMemo(() => approved.filter((i) => autoPostOf(i, d.socialByBlog, d.items)), [approved, d.socialByBlog, d.items]);
  const byHand = useMemo(() => approved.filter((i) => !auto.includes(i)), [approved, auto]);
  // Needed: nothing posts this blog on LinkedIn. Optional: the blog already posts on LinkedIn by itself, so this would
  // be a second post (kept out of the badge, critique 1 #11).
  const items = useMemo(() => byHand.filter((i) => !otherPostOf(i, d.socialByBlog, d.items)), [byHand, d.socialByBlog, d.items]);
  const optional = useMemo(() => byHand.filter((i) => otherPostOf(i, d.socialByBlog, d.items)), [byHand, d.socialByBlog, d.items]);
  // D7: a LinkedIn video post that waits for the owner's voice on its reel (shown with "Record your voice first").
  const autoRows = useMemo(() => {
    const rows = auto.map((item) => ({ item, post: autoPostOf(item, d.socialByBlog, d.items) }));
    for (const p of d.socialPosts) {
      if (!p.needs_voiceover || d.paused?.has("video") || ["cancelled", "published", "failed"].includes(p.status)) continue;
      const reel = d.items.filter((i) => i.parent_id === p.blog_item_id && i.type === "video").sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))[0];
      if (reel && !rows.some((r) => r.item.id === reel.id)) rows.push({ item: reel, post: p });
    }
    return rows;
  }, [auto, d.socialPosts, d.socialByBlog, d.items, d.paused]);
  const voiceRows = autoRows.filter((r) => r.post.needs_voiceover);
  const autoOnly = autoRows.filter((r) => !r.post.needs_voiceover);
  const groups = useMemo(() => {
    const m = new Map();
    for (const i of items) { if (!m.has(i.topic_id)) m.set(i.topic_id, []); m.get(i.topic_id).push(i); }
    return [...m.entries()].map(([tid, list]) => ({ topic: d.topicById.get(tid), list }));
  }, [items, d.topicById]);

  return (
    <div className="page">
      <PageHeader title="To post" subtitle="What you post by hand, and what posts by itself." />
      {!loading && (byHand.length > 0 || autoRows.length > 0) && (
        <p className="-mt-4 mb-6 flex items-start gap-2 text-callout text-ink-mute lg:-mt-6"><Linkedin className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />Approved LinkedIn posts go out by themselves after the blog is live.</p>
      )}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-[420px] rounded-control" />)}</div>
      ) : !byHand.length ? (
        <Card><EmptyState icon={PackageOpen} title="Nothing to post by hand">
          Approved LinkedIn posts go out by themselves.{pausedText(d.paused) && <span className="mt-1 block" data-testid="ready-paused">{pausedText(d.paused)}</span>}
        </EmptyState></Card>
      ) : (
        <>
          {items.length > 0 && <HandSection title="Post these yourself" list={items} onPosted={setPosting} />}
          {optional.length > 0 && (
            <HandSection title="Optional: post by hand" note="Their blogs already post on LinkedIn by themselves. Post these only if you want a second post." list={optional} onPosted={setPosting} testid="ready-optional" optional />
          )}
        </>
      )}
      {/* D7: a LinkedIn video post that needs the owner's voice first is the one thing here that needs the owner, so
          it gets its own heading first (critique 2 #4). */}
      {!loading && voiceRows.length > 0 && <AutoSection title="Waiting for your voice" note="Record your voice on the reel. Then approve its LinkedIn post." rows={voiceRows} testid="ready-voice" />}
      {!loading && autoOnly.length > 0 && <AutoSection title="Posts by itself on LinkedIn" note="You don't need to do anything here." rows={autoOnly} testid="ready-auto" />}
      <PostedSheet open={!!posting} onClose={() => setPosting(null)} item={posting} onSubmit={(url) => d.actions.markPosted(posting, url)} />
    </div>
  );
}

function AutoSection({ title, note, rows, testid }) {
  const d = useData();
  return (
    <section className="mb-10" data-testid={testid}>
      <h2 className="text-title-2 font-bold">{title}</h2>
      <p className="mt-1 text-callout text-ink-mute">{note}</p>
      <Card className="mt-3 overflow-hidden">
        {rows.map(({ item, post }, k) => {
          const T = TYPE_META[item.type];
          return (
            <button key={item.id} type="button" onClick={() => navigate(post.needs_voiceover ? `/review/${item.id}` : `/review/${item.id}?filter=all`)} className={cx("flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-fill", k > 0 && "hairline-t")}>
              <ItemThumb item={item} className={item.type === "graphic" ? "h-11 w-11" : "h-[50px] w-10"} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-headline font-medium text-ink"><Linkedin className="h-4 w-4 text-info" />{T.label}{item.type === "graphic" && item.body?.kind ? ` · ${graphicKind(item.body.kind)}` : ""}</span>
                <span className="block truncate text-footnote text-ink-mute">{d.topicById.get(item.topic_id)?.title || ""}</span>
              </span>
              {post.needs_voiceover ? <Chip tone="warn" size="sm">Record your voice</Chip>
                : post.status === "pending_review" ? <Chip tone="brand" size="sm">Needs your OK</Chip>
                  : post.status === "published" ? <Chip tone="info" size="sm">Posted</Chip>
                    : <Chip tone="ok" size="sm">After the blog is live</Chip>}
            </button>
          );
        })}
      </Card>
    </section>
  );
}

function HandSection({ title, note, list, onPosted, testid, optional }) {
  const d = useData();
  return (
    <section className="mb-10" data-testid={testid}>
      <h2 className="text-title-2 font-bold">{title}</h2>
      {note && <p className="mt-1 text-callout text-ink-mute">{note}</p>}
      <motion.div layout className="mt-3 grid gap-4 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]">
        <AnimatePresence>
          {list.map((item) => {
            const topic = d.topicById.get(item.topic_id);
            const base = item.body?.slug || topic?.primary_keyword || topic?.title || item.type;
            const files = filesFor(d.assets, item, base);
            const name = item.type === "graphic" && item.body?.kind ? `${graphicKind(item.body.kind)} graphic` : TYPE_META[item.type].label;
            return (
              <motion.div key={item.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={spring} className="card flex flex-col overflow-hidden" data-testid="topost-card">
                <button onClick={() => navigate(`/review/${item.id}?filter=done`)} aria-label={`Open ${name.toLowerCase()} for ${topic?.title || "this blog"}`} className="block bg-surface-sunken p-4">
                  <ItemThumb item={item} className={cx("mx-auto rounded-control", item.type === "graphic" ? "aspect-square w-[64%]" : "aspect-[4/5] w-[56%]")} />
                </button>
                <div className="flex flex-1 flex-col p-4">
                  <div className="text-headline font-semibold text-ink">{name}</div>
                  <div className="truncate text-footnote text-ink-mute">For: {itemTitle(d.itemById.get(item.parent_id), topic) || topic?.title || "—"}</div>
                  <p className="mt-2 line-clamp-3 flex-1 text-callout text-ink-soft">{item.body?.caption_linkedin || item.body?.caption || "No text yet"}</p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <Button icon={Download} onClick={() => downloadMany(files)} disabled={!files.length} className="max-lg:h-[50px]">Save</Button>
                    <CopyButton text={captionOf(item)} label="Copy text" size="md" className="max-lg:h-[50px]" />
                  </div>
                  {/* Optional posts get a quiet button: nothing here is required (critique 2 #4). */}
                  <Button variant={optional ? "secondary" : "primary"} icon={Send} className="mt-2 w-full max-lg:h-[50px]" onClick={() => onPosted(item)}>I posted it</Button>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </motion.div>
    </section>
  );
}
