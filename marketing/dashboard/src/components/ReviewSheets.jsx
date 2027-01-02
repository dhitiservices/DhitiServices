import { useEffect, useRef, useState } from "react";
import { Check, Send } from "lucide-react";
import { Sheet } from "./Sheet.jsx";
import { Button, Kbd, Switch, cx } from "./ui.jsx";
import { socialValues, DocumentPages, useUnseenPages, creativeLine } from "./linkedin/PostCard.jsx";
import { formatOptions, captionChecks, commentChecks, blocking, FORMAT_LABEL, needsVoice } from "../lib/linkedin.js";
import { claimSummary } from "../lib/claims.js";
import { MOD } from "../lib/hotkeys.js";
import { toISTInput, fromISTInput, formatDateTime } from "../lib/format.js";
import { useData } from "../lib/store.jsx";
import { afterDue, afterSentBack, notRunning, publishState } from "../lib/truth.js";
import { defaultBlogSlot, slotClash } from "../lib/slots.js";
import { PublishTimePicker } from "./PublishTimePicker.jsx";

/**
 * Approve a blog: the go-live time (IST), one simple LinkedIn question when the blog has a LinkedIn post, and a red
 * check box when any fact is not checked against its source.
 */
export function ApproveSheet({ open, onClose, item, topic, onApprove }) {
  const [value, setValue] = useState("");
  const [postLi, setPostLi] = useState(true);
  const [factsOk, setFactsOk] = useState(false);
  const [showPages, setShowPages] = useState(false);
  // Reset only when the sheet opens or moves to another item. Polls, focus refetches and realtime events create a
  // new `item` object every few seconds; resetting on those would silently undo the time the owner picked.
  const d = useData();
  const { settings, socialByBlog, items, linkedin } = d;
  const pub = publishState(d);
  const latest = useRef({ item, topic, items, settings });
  latest.current = { item, topic, items, settings };
  useEffect(() => {
    // The default follows the engine's slot rules (lib/slots.js): never past, one blog a day, the weekly cap.
    const l = latest.current;
    if (open && l.item) setValue(toISTInput(defaultBlogSlot(l.item, l.topic, { items: l.items, settings: l.settings })));
    if (open) { setPostLi(true); setFactsOk(false); setShowPages(false); }
  }, [open, item?.id]);
  const iso = fromISTInput(value);
  const past = iso && new Date(iso) < new Date(Date.now() - 60000);
  // A time the owner picked by hand that puts two blogs on one day or goes over the weekly cap is pointed out.
  const clash = item ? slotClash(iso, item, { items, settings }) : null;

  // LinkedIn: only a post that is waiting for review can be approved here (LINKEDIN.md 2.4 guard).
  const post = item ? socialByBlog.get(item.id) : null;
  const askLi = post && post.status === "pending_review";
  const values = askLi ? socialValues(post) : null;
  const opt = askLi ? formatOptions(item, items).find((o) => o.format === values.format) : null;
  const voice = askLi && needsVoice(post, opt);
  const liBlocked = askLi && (!opt?.ok || voice || blocking(captionChecks(values.caption)) || blocking(commentChecks(values.first_comment)));
  // One model (critique 1 #5): the switch is on by default and Approve approves the blog and its LinkedIn post. A
  // carousel posted with it must have every page looked at first. Approve is never blocked by that (critique 2 #2):
  // with pages unseen it approves the blog now and the post waits for the carousel, whose own Approve (next in the
  // queue) approves the post with this exact text. Turning the switch off approves only the blog.
  const unseen = useUnseenPages(askLi && !liBlocked && opt?.item?.status === "pending_review" ? opt.item : null);
  const also = askLi && !liBlocked ? creativeLine(opt, unseen) : null;
  const liOn = askLi && postLi && !liBlocked;
  const pagesLeft = liOn && !!also && !also.ok;
  const facts = claimSummary(item?.body);
  // No fact list at all also needs the owner's own tick: nothing was checked for them.
  const factsBad = !facts || !facts.allChecked;
  const canSubmit = !!iso && (!factsBad || factsOk);
  const instead = item?.status === "changes_requested";

  const submit = () => {
    if (!canSubmit) return;
    const social = liOn ? { post, ...values, creativeId: opt?.item?.id } : null;
    onApprove(iso, pagesLeft ? null : social, pagesLeft ? social : null);
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={instead ? "Approve this version instead?" : "Approve this blog"}
      description={instead ? "You sent it back. This stops the fix we are making and uses this version as it is." : "Pick when it goes live on dhitiservices.com."}
      width={720}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Check} onClick={submit} disabled={!canSubmit} kbd="↵" data-testid="approve-sheet-submit">{instead ? "Approve this version" : factsBad ? "Approve anyway" : "Approve"}</Button>
        </>
      }
    >
      {/* Enter approves from anywhere in the sheet (the footer shows ↵); Space picks a day or time. */}
      <form
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !["SELECT", "BUTTON", "INPUT"].includes(e.target.tagName) && canSubmit) { e.preventDefault(); submit(); } }}
      >
        <PublishTimePicker
          value={value}
          onChange={setValue}
          publishDays={settings?.publish_days || []}
          plannedDay={topic?.planned_publish_date}
          idPrefix="approve"
          autoFocus
        />
        <div className={cx("mt-4 rounded-card px-4 py-3 text-callout", past ? "bg-warn-tint text-warn" : "bg-surface-sunken text-ink-soft")} data-testid="approve-summary">
          {iso ? (past ? afterDue(d) : <>Planned for <span className="font-semibold text-ink">{formatDateTime(iso)}</span> (India time).{notRunning(pub) ? ` ${pub.words}` : ""}</>) : "Pick a day and time."}
        </div>
        {clash && !past && (
          <div className="mt-2 rounded-xl bg-warn-tint px-4 py-3 text-callout text-warn" data-testid="approve-clash">{clash} Pick another day, or approve anyway.</div>
        )}

        {askLi && (
          <div className="card mt-4 p-4" data-testid="approve-linkedin">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div id="approve-li-q" className="text-callout font-semibold text-ink">Also post on LinkedIn after it goes live</div>
                <div className="mt-0.5 text-footnote text-ink-mute">
                  {voice ? "Record your voice first. This post uses the reel, and the reel has no voice yet."
                    : liBlocked
                      ? (opt && !opt.ok ? `The ${FORMAT_LABEL[values.format].toLowerCase()} can't be posted yet: ${opt.why.toLowerCase()}.` : "Fix the LinkedIn post text first (see the LinkedIn card).")
                      : `As a ${FORMAT_LABEL[values.format].toLowerCase()}, with the blog link in the first comment.`}
                </div>
              </div>
              <Switch checked={liOn} onChange={(v) => !liBlocked && setPostLi(v)} label="Also post on LinkedIn after the blog is live" />
            </div>
            {/* One note in the same place whatever the switch says, so the sheet never jumps (critique 2 #2). */}
            {!liBlocked && also && (
              <div className="mt-3 min-h-[56px] rounded-control bg-fill px-3 py-2 text-footnote text-ink-soft" data-testid="approve-pages">
                {!liOn ? "Only the blog is approved. The LinkedIn post waits for you on Today."
                  : also.ok ? also.text
                    : `The post waits for the carousel: you've seen ${Math.max(0, (unseen.total || 0) - unseen.length)} of ${unseen.total} pages. Approving the carousel next approves the post too.`}
                {liOn && pagesLeft && (
                  <button type="button" onClick={() => setShowPages((v) => !v)} aria-expanded={showPages} className="hit ml-1 font-semibold text-ink underline underline-offset-2" data-testid="approve-show-pages">
                    {showPages ? "Hide the pages" : "Show the pages"}
                  </button>
                )}
              </div>
            )}
            {liOn && pagesLeft && showPages && (
              <div className="mx-auto mt-3 w-full max-w-[240px] overflow-hidden rounded-control shadow-hair-strong">
                <DocumentPages item={opt.item} title={item?.body?.frontmatter?.title || item?.title || ""} />
              </div>
            )}
            {liOn && linkedin?.status !== "connected" && (
              <div className="mt-3 rounded-control bg-fill px-3 py-2 text-footnote text-ink-soft">LinkedIn is not connected yet. The post waits until you connect it in Settings.</div>
            )}
          </div>
        )}

        {factsBad && (
          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-card bg-warn-tint p-4" data-testid="approve-facts">
            <input type="checkbox" checked={factsOk} onChange={(e) => setFactsOk(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0 accent-[#161110] dark:accent-[#F6F1EC]" />
            <span className="min-w-0 text-callout text-ink-soft">
              <span className="block font-semibold text-warn">{!facts ? "This blog has no fact list" : facts.unchecked.length === 1 ? "1 fact is not checked" : `${facts.unchecked.length} facts are not checked`}</span>
              {!facts ? "I checked every fact and source myself and they are right." : `I checked ${facts.unchecked.length === 1 ? "it" : "them"} myself and ${facts.unchecked.length === 1 ? "it is" : "they are"} right.`}
            </span>
          </label>
        )}
        <button type="submit" className="hidden" />
      </form>
    </Sheet>
  );
}

const SUGGESTIONS = ["Shorter", "Simpler words", "Different photo"];

export function ChangesSheet({ open, onClose, item, onSubmit, initialText }) {
  const data = useData();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // Same rule as ApproveSheet: a refetch must never wipe feedback that is being typed. `initialText` fills the box
  // ("Ask Studio to fix it" on a blog that fails a website check).
  const feedbackRef = useRef(item?.feedback);
  feedbackRef.current = initialText || item?.feedback;
  useEffect(() => { if (open) setText(feedbackRef.current || ""); }, [open, item?.id]);
  const ok = text.trim().length >= 3;
  const submit = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try { await onSubmit(text); onClose(); } finally { setBusy(false); }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="What should change?"
      description={afterSentBack(data)}
      width={540}
      footer={
        <>
          <span className="mr-auto hidden items-center gap-1 text-caption text-ink-mute lg:flex"><Kbd>{MOD}</Kbd><Kbd>↵</Kbd> to send</span>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Send} onClick={submit} disabled={!ok} loading={busy}>Send</Button>
        </>
      }
    >
      <textarea
        data-autofocus
        aria-label="What should change"
        rows={5}
        maxLength={4000}
        className="input min-h-[120px] resize-y text-headline leading-[25px]"
        placeholder="What should change? For example: start with a real story, and add one more source."
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); submit(); } }}
      />
      <div className="mt-3 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => setText((t) => (t.trim() ? `${t.trim()}\n${s}.` : `${s}.`))}
            className="hit h-8 rounded-full bg-fill px-3 text-footnote font-medium text-ink-soft transition-colors duration-quick hover:bg-fill-strong hover:text-ink"
          >
            + {s}
          </button>
        ))}
      </div>
      {text.length > 3500 && <div className="tnum mt-2 text-right text-footnote text-ink-mute">{text.length.toLocaleString("en-IN")} / 4,000</div>}
    </Sheet>
  );
}

export function PostedSheet({ open, onClose, item, onSubmit }) {
  const [url, setUrl] = useState("");
  useEffect(() => { if (open) setUrl(""); }, [open]);
  const valid = !url.trim() || /^https?:\/\/\S+$/i.test(url.trim());
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="I posted it"
      description="If you like, paste the link to the post so you can find it later."
      width={460}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Check} disabled={!valid} onClick={() => { onSubmit(url); onClose(); }}>Done</Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); if (valid) { onSubmit(url); onClose(); } }}>
        <input data-autofocus aria-label="Link to the post" type="url" inputMode="url" placeholder="https://www.linkedin.com/posts/…" className="input h-11" value={url} onChange={(e) => setUrl(e.target.value)} />
        {!valid && <div className="mt-2 text-footnote font-medium text-danger">Enter a full link starting with https://</div>}
        <div className="mt-3 text-footnote text-ink-mute">{item?.title}</div>
      </form>
    </Sheet>
  );
}
