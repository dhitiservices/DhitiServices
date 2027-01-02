// The channel posts made from one live article (Studio v8): LinkedIn, the Groundwork newsletter, a carousel and an
// Instagram caption with a reel brief. Each has its own preview, status, yes and link. Studio never posts them: a person
// posts the approved text and pastes the link, which the database accepts once.
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, CalendarDays, Check, Link2, MessageSquare, Share2, Trash2, Undo2 } from "lucide-react";
import { Button, Chip, CopyButton, Field, Segmented, cx } from "./ui.jsx";
import { Confirm, Sheet } from "./Sheet.jsx";
import { useToast } from "./Toast.jsx";
import { useData } from "../lib/store.jsx";
import { useLocation } from "../lib/router.jsx";
import { formatDate, dateOnly, todayIST } from "../lib/format.js";
import { safeHref } from "../lib/safe.js";
import { CHANNELS, CHANNEL_STATUS, channelLink, channelText, linkProblem } from "../lib/channels.js";

const day = (v) => formatDate(String(v).length === 10 ? dateOnly(v) : v, { day: "numeric", month: "short" });

function Para({ text, className }) {
  return <p className={cx("whitespace-pre-line text-body text-ink", className)}>{text}</p>;
}
function Needs({ title, list = [] }) {
  if (!list.length) return null;
  return (
    <div className="mt-5">
      <h4 className="text-footnote font-semibold text-ink-soft">{title}</h4>
      <ul className="mt-1.5 space-y-1 text-callout text-ink-soft">{list.map((a, i) => <li key={i}>{a.what} <span className="text-ink-mute">({a.source})</span></li>)}</ul>
    </div>
  );
}

/** What the reader will see, per channel, as text. Pictures are described, not faked. */
function Preview({ post }) {
  const b = post.body || {};
  if (post.channel === "linkedin") return <><Para text={b.text} />{b.first_comment && <div className="mt-4 rounded-control bg-fill p-3"><div className="text-caption font-semibold text-ink-mute">First comment</div><p className="mt-0.5 text-callout text-ink">{b.first_comment} <span className="text-ink-mute">(the article link is added when you copy)</span></p></div>}</>;
  if (post.channel === "newsletter") {
    return (
      <article>
        <h4 className="text-title-2 font-semibold text-ink">{b.title}</h4>
        <p className="mt-1 text-callout text-ink-mute">{b.subtitle}</p>
        <Para text={b.intro} className="mt-4" />
        {(b.sections || []).map((s, i) => <section key={i} className="mt-5"><h5 className="text-headline font-semibold text-ink">{s.heading}</h5><Para text={s.text} className="mt-1" /></section>)}
        <Para text={b.closing} className="mt-5" />
      </article>
    );
  }
  if (post.channel === "carousel") {
    return (
      <>
        <ol className="no-scrollbar -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2" aria-label="Slides" tabIndex={0}>
          {(b.slides || []).map((s, i) => (
            <li key={i} className="flex aspect-[4/5] w-[200px] shrink-0 snap-start flex-col justify-between rounded-control bg-surface p-4 shadow-[0_0_0_1px_var(--hairline)]">
              <span className="tnum text-caption font-semibold text-ink-mute">{i + 1} of {b.slides.length}</span>
              <span><span className="block text-headline font-semibold text-ink">{s.heading}</span><span className="mt-1.5 block text-footnote text-ink-soft">{s.text}</span></span>
            </li>
          ))}
        </ol>
        <h4 className="mt-4 text-footnote font-semibold text-ink-soft">Post text</h4>
        <Para text={b.text} className="mt-1" />
        <Needs title="Pictures it needs" list={b.assets} />
      </>
    );
  }
  const shots = b.reel?.shots || [];
  return (
    <>
      <h4 className="text-footnote font-semibold text-ink-soft">Caption</h4>
      <Para text={b.caption} className="mt-1" />
      {shots.length > 0 && (
        <>
          <h4 className="mt-5 text-footnote font-semibold text-ink-soft">Reel, {shots.reduce((t, s) => t + (Number(s.seconds) || 0), 0)} seconds. Hook: “{b.reel.hook}”</h4>
          <ol className="mt-2 divide-y divide-[var(--hairline)]">
            {shots.map((s, i) => (
              <li key={i} className="flex gap-4 py-2.5">
                <span className="tnum w-10 shrink-0 text-footnote font-semibold text-ink-mute">{s.seconds} s</span>
                <span className="min-w-0 text-callout"><span className="block text-ink">“{s.say}”</span><span className="mt-0.5 block text-ink-mute">Show: {s.show}{s.screen ? `. On screen: ${s.screen}` : ""}</span></span>
              </li>
            ))}
          </ol>
        </>
      )}
      <Needs title="What to film or prepare" list={b.reel?.needs} />
    </>
  );
}

const EVENT = { saved: "Written", updated: "Rewritten", approve: "Approved", undo: "Approval undone", changes: "Sent back", schedule: "Date set", posted: "Posted", cancel: "Dropped", claimed: "Posting started", result: "Posting result", not_posted: "Checked: it did not go out", fix_link: "Link corrected" };

export function Channels({ slug, sourceSha, packs, events, reload }) {
  const d = useData();
  const toast = useToast();
  const mine = packs.rows.filter((p) => p.slug === slug && p.status !== "cancelled");
  const first = CHANNELS.find((c) => mine.some((p) => p.channel === c.key && p.status === "pending_review")) || CHANNELS.find((c) => mine.some((p) => p.channel === c.key)) || CHANNELS[0];
  const asked = useLocation().search.get("channel");
  const [pick, setPick] = useState(CHANNELS.some((c) => c.key === asked) ? asked : null);
  const [drop, setDrop] = useState(false);
  const statusRef = useRef(null);
  const toStatus = useRef(false);
  const channel = pick || first.key;
  const [ask, setAsk] = useState(null); // changes | posted | schedule
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(null);
  const post = mine.find((p) => p.channel === channel);
  const meta = CHANNELS.find((c) => c.key === channel);

  // The button that was pressed is gone after the status changes: put the keyboard on the new status, not on the page.
  useEffect(() => { if (toStatus.current && statusRef.current) { toStatus.current = false; statusRef.current.focus(); } }, [post?.status, busy]);

  const act = async (action, o = {}, done) => {
    setBusy(action); setPick(channel); // stay on this channel: its status just changed, and the default would jump away
    try {
      await d.backend.channelPostAct(post.id, action, o);
      await reload();
      toast({ tone: "ok", title: done });
      setAsk(null); setValue(""); setDrop(false); toStatus.current = true;
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save that", description: `${e.message[0].toUpperCase()}${e.message.slice(1)}.` });
      await reload();
    } finally { setBusy(null); }
  };

  if (packs.off || packs.failed) {
    return (
      <div className="card p-5" data-testid="channels-off">
        <p className="text-headline font-semibold text-ink">{packs.off ? "Channel posts are not switched on yet" : "Couldn't load the channel posts"}</p>
        <p className="mt-1 text-callout text-ink-mute">{packs.off ? "The database part is ready and tested, and waits for your OK. After that, every new article brings a LinkedIn post, a newsletter issue, a carousel and a reel brief here, each with its own yes." : "Your work is safe. Studio tries again when you come back to this page."}</p>
      </div>
    );
  }
  const stale = post && sourceSha && post.source_sha256 !== sourceSha && post.status !== "posted";
  const log = post ? events.rows.filter((e) => e.post_id === post.id).slice(0, 6) : [];
  const status = post && CHANNEL_STATUS[post.status];
  const open = !!post?.claim_key; // a posting try that never reported back
  const wrong = ["posted", "fix_link"].includes(ask) && value.trim() ? linkProblem(channel, value) : null;
  return (
    <div className="card overflow-hidden" data-testid="channels">
      <div className="edge-fade no-scrollbar overflow-x-auto p-3 pb-0">
        <Segmented value={channel} onChange={setPick} label="Channel" layoutId="chan" className="min-w-max"
          options={CHANNELS.map((c) => { const p = mine.find((x) => x.channel === c.key); return { value: c.key, label: `${c.short}${p?.status === "pending_review" ? " •" : ""}`, ariaLabel: `${c.short}, ${p ? CHANNEL_STATUS[p.status].label.toLowerCase() : "nothing yet"}` }; })} />
      </div>
      <div className="p-5">
        {!post ? (
          <div>
            <p className="text-headline font-semibold text-ink">No {meta.label} for this article yet</p>
            <p className="mt-1 text-callout text-ink-mute">The weekly run writes them for each new article once it is live.</p>
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span ref={statusRef} tabIndex={-1} className="rounded-full outline-offset-2"><Chip tone={status.tone} data-testid="channel-status">{status.label}</Chip></span>
              <span className="text-footnote text-ink-mute">
                {post.status === "posted" ? `Posted ${day(post.posted_at)}` : post.status === "approved" ? (post.scheduled_for ? `Planned for ${day(post.scheduled_for)}` : "No date yet") : `Written ${day(post.updated_at)}`}
              </span>
              {post.status === "posted" && safeHref(post.posted_url) && <a href={safeHref(post.posted_url)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-footnote font-semibold text-ink underline underline-offset-2">Open the post <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></a>}
            </div>
            {post.note && post.status === "changes_requested" && <p className="mb-4 rounded-control bg-warn-tint px-3 py-2.5 text-callout text-ink">You asked: {post.note}</p>}
            {post.last_error && post.status === "failed" && <p className="mb-4 rounded-control bg-danger-tint px-3 py-2.5 text-callout text-danger">It did not go out: {post.last_error}. You can post it by hand and paste the link.</p>}
            {stale && <p className="mb-4 rounded-control bg-warn-tint px-3 py-2.5 text-callout text-ink">The article changed after this was written. Check that it still matches.</p>}
            {open && <p className="mb-4 rounded-control bg-warn-tint px-3 py-2.5 text-callout text-ink">The last posting try gave no answer. Look at the channel first. Until you say what you found, it can't be posted, moved or dropped.</p>}
            <Preview post={post} />
            <div className="mt-6 flex flex-wrap gap-2 border-t border-[var(--hairline)] pt-4">
              {["pending_review", "changes_requested"].includes(post.status) && (
                <>
                  <Button variant="primary" icon={Check} loading={busy === "approve"} disabled={!!busy} onClick={() => act("approve", { sha: post.content_sha256 }, `${meta.label} approved`)} data-testid="channel-approve">Approve</Button>
                  <Button icon={MessageSquare} disabled={!!busy} onClick={() => setAsk("changes")}>Ask for a change</Button>
                  <Button variant="plain" icon={Trash2} disabled={!!busy} onClick={() => setDrop(true)} data-testid="channel-drop">Don't use this</Button>
                </>
              )}
              {open && (
                <>
                  <Button variant="primary" icon={Link2} disabled={!!busy} onClick={() => setAsk("posted")}>It is out, save the link</Button>
                  <Button loading={busy === "not_posted"} disabled={!!busy} onClick={() => act("not_posted", {}, "Saved: it did not go out")}>It did not go out</Button>
                </>
              )}
              {post.status === "posted" && <Button variant="plain" icon={Link2} disabled={!!busy} onClick={() => { setValue(post.posted_url || ""); setAsk("fix_link"); }} data-testid="channel-fix-link">Fix the link</Button>}
              {["approved", "failed"].includes(post.status) && !open && (
                <>
                  <CopyButton size="md" variant="primary" label="Copy to post" text={channelText(post, channelLink(channel, slug))} />
                  <Button icon={Link2} disabled={!!busy} onClick={() => setAsk("posted")} data-testid="channel-posted">I posted it</Button>
                  {post.status === "approved" && <Button icon={CalendarDays} disabled={!!busy} onClick={() => { setValue(post.scheduled_for || todayIST()); setAsk("schedule"); }}>{post.scheduled_for ? "Change date" : "Pick a date"}</Button>}
                  <Button variant="plain" icon={Undo2} disabled={!!busy} onClick={() => act("undo", {}, "Approval undone")}>Undo approval</Button>
                  {post.status === "failed" && <Button variant="plain" icon={Trash2} disabled={!!busy} onClick={() => setDrop(true)}>Don't use this</Button>}
                </>
              )}
            </div>
            {log.length > 0 && (
              <details className="mt-4 text-footnote text-ink-mute">
                <summary className="cursor-pointer font-semibold">History</summary>
                <ul className="mt-2 space-y-1">{log.map((e) => <li key={e.id}><span className="tnum">{day(e.created_at)}</span> · {EVENT[e.action] || e.action}{e.note ? `: ${e.note}` : ""}</li>)}</ul>
              </details>
            )}
          </>
        )}
      </div>
      <Sheet open={!!ask} onClose={() => setAsk(null)} width={440}
        title={ask === "changes" ? "What should change?" : ask === "posted" ? "Paste the link of the post" : ask === "fix_link" ? "Correct the link" : "When will you post it?"}
        description={ask === "posted" ? "Studio keeps the link, so this can't be posted twice by mistake." : ask === "fix_link" ? "The old link stays in the history." : undefined}
        footer={<Button variant="primary" loading={!!busy} disabled={!!busy || !value.trim() || !!wrong} onClick={() => act(ask, { value: value.trim() }, ask === "changes" ? "Sent back" : ask === "posted" ? "Saved as posted" : ask === "fix_link" ? "Link corrected" : "Date saved")} data-testid="channel-save">Save</Button>}>
        {ask === "changes" ? <Field label="Your note"><textarea className="input min-h-[96px]" maxLength={1000} value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          : ["posted", "fix_link"].includes(ask) ? <Field label="Link" hint={wrong ? <span className="text-danger" role="alert">{wrong}</span> : "It starts with https://"}><input className="input" type="url" inputMode="url" maxLength={500} value={value} onChange={(e) => setValue(e.target.value)} /></Field>
            : <Field label="Date" hint="Studio reminds you on that day. It does not post by itself."><input className="input" type="date" min={todayIST()} value={value} onChange={(e) => setValue(e.target.value)} /></Field>}
      </Sheet>
      <Confirm tone="danger" open={drop} onClose={() => setDrop(false)} title={`Drop this ${meta.label}?`} description="It leaves your list and is never posted. The article and the other channels stay as they are. The history is kept." confirmLabel="Drop it" onConfirm={() => act("cancel", {}, "Dropped")} />
    </div>
  );
}

/** "LinkedIn: to approve, Newsletter: posted" for a list row. */
export function ChannelDots({ posts }) {
  if (!posts.length) return null;
  const words = posts.map((p) => `${CHANNELS.find((c) => c.key === p.channel)?.short}: ${CHANNEL_STATUS[p.status]?.label.toLowerCase()}`).join(", ");
  return <span className="inline-flex items-center gap-1 text-caption text-ink-mute" title={words}><Share2 className="h-3.5 w-3.5" aria-hidden /><span className="tnum">{posts.filter((p) => p.status === "posted").length}/{posts.length}</span><span className="sr-only">channel posts out. {words}</span></span>;
}
