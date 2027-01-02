import { useMemo, useState } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import { Send, Download, Linkedin } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Button, CopyButton, Skeleton, EmptyState, Card, Chip, cx } from "../components/ui.jsx";
import { AgentAvatar } from "../components/Agent.jsx";
import { AGENT_BY_KEY } from "../lib/agents-registry.js";
import { PostedSheet } from "../components/ReviewSheets.jsx";
import { ItemThumb } from "../components/ItemBits.jsx";
import { TYPE_META, assetsFor, captionOf, byType, graphicKind, itemTitle, pausedText } from "../lib/model.js";
import { downloadMany, downloadName } from "../lib/media.js";
import { autoPostOf, otherPostOf } from "../lib/linkedin.js";
import { spring } from "../lib/motion.js";
import { linkedInState } from "../lib/truth.js";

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
  // Says that posts go out by themselves only when the records back it (lib/truth.js).
  const li = linkedInState(d);
  const liWorks = li.state === "ok" || li.state === "idle";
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
      <PageHeader title="To post" subtitle="What you post by hand, and what is set to post by itself." />
      {!loading && (byHand.length > 0 || autoRows.length > 0) && (
        <p className="-mt-2 mb-8 flex items-start gap-2 text-callout text-ink-mute lg:-mt-4 lg:mb-10"><Linkedin className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden /><span data-testid="ready-linkedin">{li.words}</span></p>
      )}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]">{[0, 1].map((i) => <Skeleton key={i} className="h-[520px] rounded-card" />)}</div>
      ) : !byHand.length ? (
        // The common case now (DESIGN-V7 6.5): the empty-state token with the Send glyph, two still orbs behind it.
        <EmptyState icon={Send} title="Nothing to post by hand" className="py-16 lg:py-24">
          {li.words}{pausedText(d.paused) && <> <span data-testid="ready-paused">{pausedText(d.paused)}</span></>}
        </EmptyState>
      ) : (
        <>
          {items.length > 0 && <HandSection title="Post these yourself" list={items} onPosted={setPosting} />}
          {optional.length > 0 && (
            <HandSection title="Optional: post by hand" note={liWorks ? "Their blogs have their own LinkedIn post. Post these only if you want a second post." : `Their blogs have their own LinkedIn post. ${li.words}`} list={optional} onPosted={setPosting} testid="ready-optional" optional />
          )}
        </>
      )}
      {/* D7: a LinkedIn video post that needs the owner's voice first is the one thing here that needs the owner, so
          it gets its own heading first (critique 2 #4). */}
      {!loading && voiceRows.length > 0 && <AutoSection title="Waiting for your voice" note="Record your voice on the reel. Then approve its LinkedIn post." rows={voiceRows} testid="ready-voice" agent="media-maker" />}
      {!loading && autoOnly.length > 0 && <AutoSection title={liWorks ? "Set to post by itself on LinkedIn" : "Waiting for LinkedIn"} note={liWorks ? "You don't need to do anything here." : li.words} rows={autoOnly} testid="ready-auto" agent="linkedin" />}
      <PostedSheet open={!!posting} onClose={() => setPosting(null)} item={posting} onSubmit={(url) => d.actions.markPosted(posting, url)} />
    </div>
  );
}

/** A section heading: the helper that does this work (avatar, decorative), the title and one plain line. */
function SectionHead({ title, note, agent }) {
  return (
    <div className="flex items-start gap-3">
      {agent && <AgentAvatar agent={AGENT_BY_KEY[agent]} size={28} className="mt-px" />}
      <div className="min-w-0">
        <h2 className="text-title-2 font-semibold text-ink">{title}</h2>
        {note && <p className="mt-1 text-callout text-ink-mute">{note}</p>}
      </div>
    </div>
  );
}

function AutoSection({ title, note, rows, testid, agent }) {
  const d = useData();
  return (
    <section className="mb-12" data-testid={testid}>
      <SectionHead title={title} note={note} agent={agent} />
      <Card className="mt-4 overflow-hidden">
        {rows.map(({ item, post }, k) => {
          const T = TYPE_META[item.type];
          return (
            <button key={item.id} type="button" onClick={() => navigate(post.needs_voiceover ? `/review/${item.id}` : `/review/${item.id}?filter=all`)} className={cx("flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-quick hover:bg-fill active:bg-fill-strong", k > 0 && "hairline-t")}>
              <ItemThumb item={item} className={item.type === "graphic" ? "h-11 w-11" : "h-[50px] w-10"} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-headline font-semibold text-ink"><Linkedin className="h-4 w-4 text-info" aria-hidden />{T.label}{item.type === "graphic" && item.body?.kind ? ` · ${graphicKind(item.body.kind)}` : ""}</span>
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

/** Caption text as LinkedIn shows it: hashtags in LinkedIn blue. */
function Rich({ text }) {
  return String(text).split(/(#[A-Za-z][A-Za-z0-9]*)/g).map((p, i) => (p.startsWith("#") ? <span key={i} className="font-semibold text-info">{p}</span> : p));
}

function HandSection({ title, note, list, onPosted, testid, optional }) {
  const d = useData();
  return (
    <section className="mb-12" data-testid={testid}>
      <SectionHead title={title} note={note} />
      <motion.div layout className="mt-4 grid gap-4 lg:gap-5 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]">
        <AnimatePresence>
          {list.map((item, k) => {
            const topic = d.topicById.get(item.topic_id);
            const base = item.body?.slug || topic?.primary_keyword || topic?.title || item.type;
            const files = filesFor(d.assets, item, base);
            const name = item.type === "graphic" && item.body?.kind ? `${graphicKind(item.body.kind)} graphic` : TYPE_META[item.type].label;
            const text = item.body?.caption_linkedin || item.body?.caption || "";
            return (
              // A preview of the post as it will look on LinkedIn: the page's mark and name, the text, then the media.
              <motion.div key={item.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} transition={spring} className="card flex flex-col overflow-hidden" data-testid="topost-card">
                <div className="flex items-center gap-3 px-4 pt-4">
                  <img src="/brand/dhiti-mark.webp" alt="" className="h-10 w-10 shrink-0 rounded-tag bg-white object-cover shadow-mark" draggable={false} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-callout font-semibold text-ink">{name}</div>
                    <div className="truncate text-footnote text-ink-mute">For: {itemTitle(d.itemById.get(item.parent_id), topic) || topic?.title || "–"}</div>
                  </div>
                  <Linkedin className="h-5 w-5 shrink-0 text-info" aria-hidden />
                </div>
                <p className={cx("mt-3 line-clamp-4 whitespace-pre-line break-words px-4 text-callout", text ? "text-ink" : "text-ink-mute")}>{text ? <Rich text={text} /> : "No text yet"}</p>
                <button onClick={() => navigate(`/review/${item.id}?filter=done`)} aria-label={`Open ${name.toLowerCase()} for ${topic?.title || "this blog"}`} className="group mt-3 block overflow-hidden bg-surface-sunken">
                  <ItemThumb item={item} radius="rounded-none" className={cx("w-full transition-transform duration-emphasis ease-standard group-hover:scale-[1.02]", item.type === "graphic" ? "aspect-square" : "aspect-[4/5]")} />
                </button>
                <div className="mt-auto p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <Button icon={Download} onClick={() => downloadMany(files)} disabled={!files.length} className="max-lg:h-[50px]">Save</Button>
                    <CopyButton text={captionOf(item)} label="Copy text" size="md" className="max-lg:h-[50px]" />
                  </div>
                  {/* One red per screen (DESIGN-V7 8.1): only the first post to make is primary; optional posts are
                      always quiet, since nothing there is required (critique 2 #4). */}
                  <Button variant={!optional && k === 0 ? "primary" : "secondary"} icon={Send} className="mt-2 w-full max-lg:h-[50px]" onClick={() => onPosted(item)}>I posted it</Button>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </motion.div>
    </section>
  );
}
