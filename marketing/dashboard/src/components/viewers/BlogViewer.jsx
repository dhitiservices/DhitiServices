import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ExternalLink, AlertTriangle, CheckCircle2, Link2, Pencil, X, Download, Archive } from "lucide-react";
import { renderMarkdown } from "../../lib/markdown.js";
import { countWords, readMinutes, formatLongDay, dateOnly, hostOf, formatDateTime, toISTInput, fromISTInput } from "../../lib/format.js";
import { coverOf, blogUrl } from "../../lib/model.js";
import { downloadPath, downloadName } from "../../lib/media.js";
import { useHotkeys, MOD } from "../../lib/hotkeys.js";
import { useData } from "../../lib/store.jsx";
import { PublishTimePicker } from "../PublishTimePicker.jsx";
import { SignedImage } from "../Media.jsx";
import { Button, Counter, Field, Kbd, cx } from "../ui.jsx";
import { MetaSection, MetaRow } from "./Meta.jsx";
import { safeHref } from "../../lib/safe.js";
import { FactsBanner } from "./Facts.jsx";
import { removedLine } from "../../lib/learning.js";
import { LinkedInPostCard } from "../linkedin/PostCard.jsx";

function AutoTextarea({ value, onChange, className, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} value={value} onChange={(e) => onChange(e.target.value)} className={cx("resize-none overflow-hidden", className)} {...rest} />;
}

/** Unsaved article edits survive J/K, a click on another row, a route change or a reload (this tab only). */
const draftKey = (item) => `dhiti.draft.${item.id}.v${item.version || 1}`;
function readDraft(item) {
  try { return JSON.parse(sessionStorage.getItem(draftKey(item)) || "null"); } catch { return null; }
}
function writeDraft(item, draft) {
  try { draft ? sessionStorage.setItem(draftKey(item), JSON.stringify(draft)) : sessionStorage.removeItem(draftKey(item)); } catch { /* storage unavailable */ }
}
export const hasDraft = (item) => !!item && !!readDraft(item);

/**
 * The website's checks (scripts/check-blog.mjs), computed in the browser for an edited article: the engine's stored
 * result describes the text it saved, not the owner's edit.
 */
export function clientChecks({ markdown = "", description = "", title = "" }, { words: knownWords } = {}) {
  const messages = [];
  const words = Number.isFinite(knownWords) && knownWords > 0 ? knownWords : countWords(markdown);
  const sections = (markdown.match(/^##\s+\S/gm) || []).length;
  // Plain words for the owner (critique 1 #2): what is wrong and what the website needs, no markup talk.
  if (words < 1000) messages.push(wordsLine(words));
  if (sections !== 8) messages.push(`The blog needs 8 main parts, each with its own heading. It has ${sections}.`);
  if (/\u2014/.test(markdown + description + title)) messages.push("Replace the long dashes (\u2014) with commas or full stops.");
  if (description.length > 160) messages.push(`The Google summary is ${description.length} letters. Keep it to 160 or fewer.`);
  if (!/\]\(https:/.test(markdown)) messages.push("The blog needs a link to at least one source.");
  if (/<\/?[a-z][^>]*>/i.test(markdown)) messages.push("The text has web page code in it. Take it out.");
  if (/^ {0,3}\[[^\]]+\]:\s*\S+/m.test(markdown)) messages.push("Put each link on the words it belongs to, not in a list at the end.");
  return { passed: messages.length === 0, messages, words, sections };
}
const wordsLine = (n) => `The blog needs at least 1,000 words. It has ${Number(n).toLocaleString("en-IN")}.`;

/**
 * One verdict for the Quality panel, so it can never contradict itself. An edited article (checks.stale) is judged
 * by the site's rules in the browser alone. Otherwise the engine's stored result must pass AND the same rules must
 * hold for the stored text, using the engine's word count (it mirrors the site's exact counting).
 */
export function blogVerdict(b = {}) {
  const fm = b.frontmatter || {};
  const input = { markdown: b.markdown || "", description: fm.description || "", title: fm.title || "" };
  if (b.checks?.stale) return { ...clientChecks(input), stale: true };
  const words = Number(b.word_count) || countWords(input.markdown);
  const local = b.markdown ? clientChecks(input, { words }) : { passed: words >= 1000, messages: words >= 1000 ? [] : [wordsLine(words)] };
  const stored = b.checks || {};
  const messages = [...new Set([...(stored.passed === false ? (stored.messages || []).map(websiteLine) : []), ...local.messages])];
  if (stored.passed === false && !messages.length) messages.push("The website checks did not pass");
  return { passed: messages.length === 0, messages, words, stale: false };
}

/** Statuses where the owner reviews the blog (fact card, checks, Edit). Never on approved, live or posted items (B8). */
export const reviewing = (item) => ["pending_review", "changes_requested"].includes(item?.status);

export function BlogArticle({ item, editing, setEditing, onAskFix }) {
  const { assets, actions, socialPosts } = useData();
  const review = reviewing(item);
  const fm = item.body?.frontmatter || {};
  const cover = coverOf(assets, item);
  const [draft, setDraft] = useState(null);
  const [restored, setRestored] = useState(false);
  const [saving, setSaving] = useState(false);
  const top = useRef(null);

  useEffect(() => {
    if (editing) {
      const saved = readDraft(item);
      setRestored(!!saved);
      setDraft(saved || { title: fm.title || item.title || "", description: fm.description || "", markdown: item.body?.markdown || "" });
    } else setDraft(null);
  }, [editing, item.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const html = useMemo(() => renderMarkdown(item.body?.markdown || ""), [item.body?.markdown]);
  const words = item.body?.word_count || countWords(item.body?.markdown);
  const draftWords = draft ? countWords(draft.markdown) : 0;
  const dirty = draft && (draft.title !== (fm.title || item.title || "") || draft.description !== (fm.description || "") || draft.markdown !== (item.body?.markdown || ""));
  // Keep the unsaved edit in sessionStorage while it differs from the stored article.
  useEffect(() => { if (editing && draft) writeDraft(item, dirty ? draft : null); }, [editing, draft, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = draft ? clientChecks(draft) : null;
  const discard = () => { writeDraft(item, null); setEditing(false); };

  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      await actions.saveBlog(item, { ...draft, title: draft.title.trim(), description: draft.description.trim(), wordCount: draftWords });
      writeDraft(item, null);
      setEditing(false);
      // Back to the top, where the fact card and any check that still fails are.
      requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start" }));
    } catch { /* toast shown */ } finally { setSaving(false); }
  };

  useHotkeys({ "mod+s": () => (editing ? save() : false), escape: () => (editing ? setEditing(false) : false) }, { enabled: editing });

  return (
    <article ref={top} className="mx-auto w-full max-w-[720px] scroll-mt-24 pb-16">
      {review && item.body?.owner_note && (
        <div className="mb-6 flex gap-3 rounded-2xl bg-warn-tint p-4" role="note">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
          <div className="min-w-0 text-callout text-ink-soft"><span className="font-semibold text-ink">Check this. </span>{item.body.owner_note}</div>
        </div>
      )}
      {review && <ChecksCard item={item} onAskFix={onAskFix} />}
      {review && <FactsBanner body={item.body} />}
      {/* After the owner deleted the files the cover is gone here (the website keeps its own copy). */}
      {item.media_removed_at ? (
        <div className="flex aspect-[16/9] w-full flex-col items-center justify-center rounded-3xl bg-surface-sunken text-center" data-testid="media-removed">
          <Archive className="h-6 w-6 text-ink-mute" strokeWidth={1.75} />
          <span className="mt-2 px-6 text-callout font-semibold text-ink-soft">{removedLine(item, socialPosts)}</span>
        </div>
      ) : (
        <div className="relative">
          <SignedImage path={cover?.storage_path} alt={fm.imageAlt || ""} eager className="aspect-[16/9] w-full rounded-3xl" />
          {cover && (
            <button
              onClick={() => downloadPath(cover.storage_path, downloadName(item.body?.slug, cover, "cover"))}
              aria-label="Save the cover photo"
              className="hit absolute right-3 top-3 flex h-11 items-center lg:h-9 gap-1.5 rounded-[10px] bg-surface/90 px-3 text-footnote font-semibold text-ink shadow-[0_0_0_1px_var(--hairline)] transition-colors hover:bg-surface"
            >
              <Download className="h-4 w-4" /> Save
            </button>
          )}
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {editing && draft ? (
          <motion.div key="edit" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="mt-8 space-y-5">
            <Field label="Title" counter={<Counter value={draft.title} max={70} />}>
              <AutoTextarea rows={1} aria-label="Title" className="input text-title-2 font-bold" value={draft.title} onChange={(v) => setDraft({ ...draft, title: v.replace(/\n/g, " ") })} />
            </Field>
            <Field label="Google summary" counter={<Counter value={draft.description} max={160} />} hint="Shown under the title in Google. 160 letters at most.">
              <AutoTextarea rows={2} className="input leading-[22px]" value={draft.description} onChange={(v) => setDraft({ ...draft, description: v.replace(/\n/g, " ") })} />
            </Field>
            <Field
              label="Blog text"
              counter={<span className={cx("tnum text-caption font-semibold", draftWords < 1000 ? "text-warn" : "text-ink-faint")}>{draftWords.toLocaleString("en-IN")} words</span>}
              hint="Start each section title with ##. No HTML and no long dashes (\u2014). We check it again before it goes live."
            >
              <AutoTextarea rows={18} className="input min-h-[420px] text-headline leading-[26px] tracking-normal lg:text-callout lg:leading-[23px]" value={draft.markdown} onChange={(v) => setDraft({ ...draft, markdown: v })} spellCheck />
            </Field>
            <div className="raised sticky bottom-3 z-10 flex items-center gap-2 rounded-2xl p-2 pl-4">
              <span className="min-w-0 flex-1 text-footnote text-ink-mute">
                {dirty ? (restored ? "Restored your unsaved edit" : "Unsaved changes, kept if you leave") : "No changes yet"}
                {dirty && live && !live.passed && <span className="block truncate text-caption text-warn">{live.messages[0]}</span>}
              </span>
              {dirty ? <Button variant="secondary" onClick={discard}>Cancel</Button> : <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>}
              <Button variant="primary" icon={Check} onClick={save} loading={saving} disabled={!dirty || draft.description.length > 160 || !draft.title.trim()} kbd={`${MOD}S`}>Save changes</Button>
            </div>
          </motion.div>
        ) : (
          <motion.div key="read" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            <div className="mt-8 text-footnote font-medium text-ink-mute">
              {fm.category || "Blog"} · {readMinutes(words)} min read
            </div>
            <h1 className="mt-2 text-title-l font-bold text-ink">{fm.title || item.title}</h1>
            {fm.description && <p className="mt-3 text-title-3 font-normal text-ink-soft">{fm.description}</p>}
            <div className="mt-6 flex items-center gap-3 border-y border-[color:var(--hairline)] py-4">
              <img src="/brand/dhiti-mark.webp" alt="" className="h-9 w-9 rounded-full bg-white object-cover" />
              <div className="flex-1">
                <div className="text-footnote font-semibold text-ink">Dhiti Services</div>
                <div className="text-footnote text-ink-mute">{bylineDate(item, fm)}</div>
              </div>
              {review && (
                <button onClick={() => setEditing(true)} className="hit hidden h-9 items-center gap-1.5 rounded-[10px] bg-fill px-3 text-footnote font-semibold text-ink transition-colors hover:bg-fill-strong lg:flex" data-testid="blog-edit">
                  <Pencil className="h-4 w-4" /> Edit <Kbd className="ml-0.5">E</Kbd>
                </button>
              )}
            </div>
            <div className="article mt-8" dangerouslySetInnerHTML={{ __html: html }} />
            {item.body?.meta?.faq?.length > 0 && (
              <section className="mt-12">
                <h2 className="text-title-2 font-bold text-ink">Frequently asked</h2>
                <div className="mt-4 divide-y divide-[color:var(--hairline)] rounded-2xl bg-surface shadow-[0_0_0_1px_var(--hairline)]">
                  {item.body.meta.faq.map((f, i) => (
                    <details key={i} className="group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-body font-semibold text-ink">
                        {f.q}
                        <span className="text-ink-faint transition-transform group-open:rotate-45">+</span>
                      </summary>
                      <p className="mt-2 text-body text-ink-soft">{f.a}</p>
                    </details>
                  ))}
                </div>
              </section>
            )}
            <LinkedInPostCard blog={item} />
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

/**
 * A website check fails: the first thing on screen, warn tone, in plain words, with "Ask Studio to fix it". Approve
 * waits until it is fixed, so the page never says green at the top and "fix" at the bottom (critique 1 #2).
 */
function ChecksCard({ item, onAskFix }) {
  const checks = blogVerdict(item.body || {});
  if (checks.passed) return null;
  const n = checks.messages.length;
  const ask = `Please fix this before the blog goes live:\n${checks.messages.map((m) => `- ${m}`).join("\n")}`;
  return (
    <div className="mb-3 rounded-2xl bg-warn-tint p-4" role="note" data-testid="blog-checks-card">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
        <div className="min-w-0 flex-1 text-callout text-ink-soft">
          <div className="font-semibold text-warn">{n === 1 ? "1 thing to fix before this goes live" : `${n} things to fix before this goes live`}</div>
          {n === 1 ? <p className="mt-0.5">{checks.messages[0]}</p> : (
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{checks.messages.map((m, i) => <li key={i}>{m}</li>)}</ul>
          )}
        </div>
      </div>
      {onAskFix && <Button variant="secondary" className="mt-3 w-full sm:ml-8 sm:w-auto" onClick={() => onAskFix(ask)} data-testid="ask-fix">Ask Studio to fix it</Button>}
    </div>
  );
}
/** Older stored messages in the engine's words -> plain words. */
function websiteLine(m) {
  const w = String(m).match(/^([\d,]+) words \(minimum 1,000\)$/);
  if (w) return wordsLine(w[1].replace(/,/g, ""));
  if (/source link/i.test(m)) return "The blog needs a link to at least one source.";
  if (/html/i.test(m)) return "The text has web page code in it. Take it out.";
  return m;
}

/** The byline shows the day it went live, or the day it goes live; the planned day only while nothing is set. */
function bylineDate(item, fm) {
  if (item.published_at) return formatLongDay(item.published_at);
  if (item.scheduled_for) return formatLongDay(item.scheduled_for);
  return fm.date ? formatLongDay(dateOnly(fm.date)) : "Draft";
}

export function BlogMeta({ item, topic }) {
  const { actions, settings } = useData();
  const b = item.body || {};
  const fm = b.frontmatter || {};
  const desc = fm.description || "";
  // One verdict: the stored engine result and the site's rules on the current text must agree before it reads green.
  const checks = blogVerdict(b);
  const words = checks.words;
  const [when, setWhen] = useState(toISTInput(item.scheduled_for));
  useEffect(() => setWhen(toISTInput(item.scheduled_for)), [item.scheduled_for]);
  const changed = when && fromISTInput(when) !== (item.scheduled_for ? new Date(item.scheduled_for).toISOString() : null);
  const url = blogUrl(item);

  return (
    <>
      {(item.status === "approved" || item.status === "pending_review") && (
        <MetaSection title="Goes live" id="goes-live">
          <PublishTimePicker compact idPrefix="meta" value={when} onChange={setWhen} publishDays={settings?.publish_days || []} plannedDay={topic?.planned_publish_date} />
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-caption text-ink-mute">{item.scheduled_for ? `${formatDateTime(item.scheduled_for)} (India time)` : "No time set yet"}</span>
            <AnimatePresence>
              {changed && (
                <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
                  <Button size="sm" variant="primary" onClick={() => actions.reschedule(item, fromISTInput(when))}>Save time</Button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </MetaSection>
      )}

      {item.status === "published" && url && (
        <MetaSection title="Live">
          <a href={safeHref(url)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-footnote font-semibold text-info hover:underline">
            <Link2 className="h-4 w-4" /> <span className="truncate">{url.replace(/^https?:\/\//, "")}</span>
          </a>
        </MetaSection>
      )}

      <MetaSection title="On Google">
        <MetaRow label="Web address"><span className="truncate">/blog/{b.slug}/</span></MetaRow>
        <MetaRow label="Category">{fm.category}</MetaRow>
        <MetaRow label="Search words">{b.meta?.primary_keyword || topic?.primary_keyword}</MetaRow>
        {b.meta?.secondary_keywords?.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {b.meta.secondary_keywords.map((k) => <span key={k} className="rounded-md bg-ink/[0.05] px-1.5 py-0.5 text-caption font-medium text-ink-soft">{k}</span>)}
          </div>
        )}
        <div className="mt-3 rounded-xl bg-ink/[0.035] p-3">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-caption font-semibold text-ink-mute">Google summary</span>
            <Counter value={desc} max={160} />
          </div>
          <p className="text-footnote leading-[18px] text-ink-soft">{desc || "No summary yet"}</p>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-ink/[0.06]">
            <motion.div className={cx("h-full rounded-full", desc.length > 160 ? "bg-danger" : desc.length > 144 ? "bg-warn" : "bg-ok")} initial={{ scaleX: 0 }} animate={{ scaleX: Math.min(1, desc.length / 160) }} style={{ transformOrigin: "left" }} transition={{ type: "spring", stiffness: 200, damping: 30 }} />
          </div>
        </div>
      </MetaSection>

      {reviewing(item) && <MetaSection title="Website checks">
        <MetaRow label="Words"><span className={cx("tnum", words < 1000 && "text-warn")}>{Number(words).toLocaleString("en-IN")}</span></MetaRow>
        <MetaRow label="Reading time">{readMinutes(words)} min</MetaRow>
        <div className={cx("mt-2 flex items-start gap-2 rounded-xl px-3 py-2.5 text-footnote font-medium", checks.passed ? "bg-ok-tint text-ok" : "bg-warn-tint text-warn")} data-testid="blog-checks">
          {checks.passed ? <CheckCircle2 className="mt-px h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-px h-4 w-4 shrink-0" />}
          <div className="min-w-0">
            {checks.passed
              ? (checks.stale ? "Your edit passes the website checks" : "Passes the website checks")
              : checks.messages.length === 1 ? `To fix before it goes live: ${checks.messages[0]}` : "To fix before it goes live"}
            {!checks.passed && checks.messages.length > 1 && <ul className="mt-1 list-disc pl-4 font-normal">{checks.messages.map((m, i) => <li key={i}>{m}</li>)}</ul>}
          </div>
        </div>
      </MetaSection>}

      {b.sources?.length > 0 && (
        <MetaSection title={`Sources · ${b.sources.length}`}>
          <ul className="space-y-1">
            {b.sources.map((s, i) => (
              <li key={i}>
                <a href={safeHref(s.url)} target="_blank" rel="noopener noreferrer" className="group flex items-start gap-2 rounded-lg p-1.5 -mx-1.5 transition-colors hover:bg-ink/[0.04]">
                  <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-ink/[0.05] text-caption font-bold uppercase text-ink-mute">{hostOf(s.url).charAt(0) || "?"}</span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-footnote font-medium leading-[17px] text-ink-soft group-hover:text-ink">{s.title || s.url}</span>
                    <span className="text-caption text-ink-faint">{hostOf(s.url)}</span>
                  </span>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-faint opacity-0 transition-opacity group-hover:opacity-100" />
                </a>
              </li>
            ))}
          </ul>
        </MetaSection>
      )}

      {b.cover_stock?.title && (
        <MetaSection title="Cover photo">
          <p className="text-footnote text-ink-soft">Stock photo, licensed.</p>
        </MetaSection>
      )}
    </>
  );
}
