import { Linkedin } from "lucide-react";
import { useData } from "../../lib/store.jsx";
import { navigate } from "../../lib/router.jsx";
import { autoPostOf, autoPostWords } from "../../lib/linkedin.js";
import { cx } from "../ui.jsx";

/** `aside`: a right-aligned value next to the title, in normal case (durations like "28 s" must not become "28 S"). */
export function MetaSection({ title, aside, children, className, id }) {
  return (
    <section id={id} className={cx("scroll-mt-4 px-5 py-5 [&+&]:border-t [&+&]:border-[color:var(--hairline)]", className)}>
      {title && (
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <h3 className="text-footnote font-semibold text-ink-mute">{title}</h3>
          {aside && <span className="tnum shrink-0 text-caption font-medium text-ink-mute">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

export function MetaRow({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-footnote">
      <span className="shrink-0 text-ink-mute">{label}</span>
      <span className="min-w-0 truncate text-right font-medium text-ink">{children || <span className="text-ink-faint">—</span>}</span>
    </div>
  );
}

export function CaptionBox({ text, className }) {
  return (
    <div className={cx("max-h-[260px] overflow-y-auto whitespace-pre-wrap rounded-control bg-surface-sunken p-3 text-callout text-ink-soft", className)}>
      {text || <span className="text-ink-faint">No caption</span>}
    </div>
  );
}

/** Hashtags as plain text (not blue chips: they are not links or buttons, critique 2 #17). */
export function Hashtags({ tags = [] }) {
  if (!tags.length) return null;
  return <p className="mt-2 break-words text-footnote text-ink-soft" data-testid="hashtags">{tags.map((t) => `#${t.replace(/^#/, "")}`).join(" ")}</p>;
}

/** The blog's LinkedIn post when it posts this creative by itself (see lib/linkedin.js autoPostOf), else null. */
export function useAutoPost(item) {
  const { socialByBlog, items } = useData();
  return autoPostOf(item, socialByBlog, items);
}

/** In place of a LinkedIn caption: the creative posts by itself, with the blog's LinkedIn post text. */
export function AutoPostNote({ item, post }) {
  const { itemById } = useData();
  const blog = itemById.get(item.parent_id);
  return (
    <MetaSection title="LinkedIn">
      <div className="rounded-control bg-fill px-3 py-2.5 text-footnote text-ink-soft" data-testid="auto-post-note">
        <div className="flex items-start gap-1.5 font-semibold text-ink"><Linkedin className="mt-px h-3.5 w-3.5 shrink-0 text-info" />{autoPostWords(post)}.</div>
        <div className="mt-0.5">Its text is in the blog's LinkedIn post. Don't post it on LinkedIn by hand.</div>
        {blog && <button type="button" onClick={() => navigate(`/review/${blog.id}?filter=all`)} className="hit mt-1.5 font-semibold text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink">Open the blog's LinkedIn post</button>}
      </div>
    </MetaSection>
  );
}
