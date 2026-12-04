// Domain vocabulary shared by every page: labels, tones and small selectors over the loaded data.
import { FileText, GalleryHorizontalEnd, Image as ImageIcon, Clapperboard } from "lucide-react";

export const TYPE_META = {
  blog: { label: "Blog", plural: "Blogs", icon: FileText, order: 0 },
  carousel: { label: "Carousel", plural: "Carousels", icon: GalleryHorizontalEnd, order: 1 },
  graphic: { label: "Graphic", plural: "Graphics", icon: ImageIcon, order: 2 },
  video: { label: "Reel", plural: "Reels", icon: Clapperboard, order: 3 },
};

// tone -> chip colours (see components/ui.jsx StatusChip). Labels are the owner's words (ARCHITECTURE v3.2).
export const ITEM_STATUS = {
  generating: { label: "Making it", tone: "neutral", pulse: true },
  awaiting_voiceover: { label: "Needs your voice", tone: "brand" },
  pending_review: { label: "Ready for you", tone: "brand" },
  changes_requested: { label: "Sent back", tone: "warn" },
  approved: { label: "Approved", tone: "ok" },
  rejected: { label: "Not used", tone: "neutral" },
  published: { label: "Live", tone: "info" },
  failed: { label: "Something went wrong", tone: "danger" },
};

export const TOPIC_STATUS = {
  planned: { label: "Planned", tone: "neutral" },
  producing: { label: "Making it", tone: "active", pulse: true },
  ready: { label: "Ready", tone: "ok" },
  skipped: { label: "Skipped", tone: "neutral" },
  failed: { label: "Something went wrong", tone: "danger" },
};

export const JOB_STATUS = {
  queued: { label: "Waiting", tone: "neutral", pulse: true },
  running: { label: "Working", tone: "active", pulse: true },
  done: { label: "Done", tone: "ok" },
  failed: { label: "Didn't work", tone: "danger" },
};

export const RUN_STATUS = {
  running: { label: "Working", tone: "active", pulse: true },
  succeeded: { label: "Done", tone: "ok" },
  failed: { label: "Didn't work", tone: "danger" },
};

export const RUN_KIND = { weekly: "Making this week's blogs", jobs: "Fixing what you sent back", publish: "Posting to the website", manual: "Extra work" };
export const JOB_KIND = { run_weekly: "Making this week's blogs", regenerate: "Fixing something you sent back", publish_now: "Putting a blog live now", render_video: "Adding your voice to a reel" };

/** Graphic styles (body.kind) in plain words. */
export const GRAPHIC_KIND = { stat: "Number", tip: "Tip", quote: "Quote" };
export const graphicKind = (k) => GRAPHIC_KIND[k] || (k ? k[0].toUpperCase() + k.slice(1) : "");

/** v6: the creative formats the owner can pause (settings.formats_paused). */
export const PAUSABLE = ["carousel", "graphic", "video"];
/** "Carousels, graphics and reels are paused. Only blogs for now." or "" (v6, settings.formats_paused). */
export function pausedText(paused) {
  const names = PAUSABLE.filter((t) => paused?.has(t)).map((t) => TYPE_META[t].plural.toLowerCase());
  if (!names.length) return "";
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  return `${list[0].toUpperCase()}${list.slice(1)} ${names.length > 1 ? "are" : "is"} paused. Only blogs for now.`;
}

export const REVIEWABLE = ["pending_review", "awaiting_voiceover"];

export const byType = (a, b) => (TYPE_META[a.type]?.order ?? 9) - (TYPE_META[b.type]?.order ?? 9);

export function itemTitle(item, topic) {
  if (!item) return "";
  if (item.type === "blog") return item.body?.frontmatter?.title || item.title || topic?.title || "Untitled blog";
  const base = item.title || topic?.title || "Untitled";
  return base;
}

export function captionOf(item) {
  const b = item?.body || {};
  const tags = (b.hashtags || []).map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
  const text = b.caption || b.caption_linkedin || b.caption_instagram || "";
  return [text, tags].filter(Boolean).join("\n\n");
}

export function assetsFor(assets, itemId) {
  return assets.filter((a) => a.content_item_id === itemId).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

export const coverOf = (assets, item) => assetsFor(assets, item.id).find((a) => a.kind === "blog_cover");

/** Small thumbnail asset for any item type. */
export function thumbOf(assets, item) {
  const list = assetsFor(assets, item.id);
  return (
    list.find((a) => a.kind === "blog_cover") ||
    list.find((a) => a.kind === "carousel_slide") ||
    list.find((a) => a.kind === "graphic" && (a.width === a.height || a.meta?.variant === "square")) ||
    list.find((a) => a.kind === "graphic") ||
    list.find((a) => a.kind === "video_poster") ||
    null
  );
}

export function blogUrl(item) {
  return item?.published_url || (item?.body?.slug ? `https://www.dhitiservices.com/blog/${item.body.slug}/` : null);
}

/** Search Console property, the same default as site-report (engine src/site/google.js DEFAULT_GSC_PROPERTY). */
export const GSC_PROPERTY = "sc-domain:dhitiservices.com";

/**
 * Search Console URL inspection for a live post: the owner presses "Request indexing" there. Same link as the
 * publish Action's job summary (engine src/publish/indexing.js searchConsoleInspectUrl); no database field needed.
 */
export function searchConsoleUrl(url, property = GSC_PROPERTY) {
  return url ? `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(property)}&id=${encodeURIComponent(url)}` : null;
}

/** One status label for a reel while the owner-voiceover step runs (replaces "Needs voiceover" while rendering). */
export function voiceoverChip(item, jobs) {
  if (item?.status !== "awaiting_voiceover") return null;
  const vo = voiceoverState(item, jobs);
  if (vo.state !== "rendering") return null;
  // One chip for the whole step, queued or running (critique 2 #3).
  return { label: "Adding your voice", tone: "neutral", pulse: true };
}

/** Carousel pages of an item (its carousel_slide assets, in order). */
export const slideAssets = (assets, item) => assetsFor(assets, item.id).filter((a) => a.kind === "carousel_slide");

/** What a piece is, in a few words: the blog's title, "Carousel · 6 pages", "Number graphic", "Reel · 28 s". */
export function pieceTitle(item, topic, assets = []) {
  if (!item) return "";
  if (item.type === "blog") return itemTitle(item, topic);
  if (item.type === "carousel") { const n = slideAssets(assets, item).length; return n ? `Carousel · ${n} pages` : "Carousel"; }
  if (item.type === "graphic") return item.body?.kind ? `${graphicKind(item.body.kind)} graphic` : "Graphic";
  if (item.type === "video") {
    const secs = Number(item.body?.voiceover?.duration) || (item.body?.scenes || []).reduce((a, x) => a + (Number(x.duration) || 0), 0);
    return secs ? `Reel · ${Math.round(secs)} s` : "Reel";
  }
  return TYPE_META[item.type]?.label || "Piece";
}

/** Where the owner-voiceover step stands for a reel: idle | rendering (queued/running) | failed. */
export function voiceoverState(item, jobs) {
  const list = jobs
    .filter((j) => j.kind === "render_video" && j.payload?.content_item_id === item.id)
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  const latest = list[0];
  if (latest && (latest.status === "queued" || latest.status === "running")) return { state: "rendering", job: latest };
  // A failure belongs to this cycle only if it was requested after the item last changed (a new script resets it).
  if (latest && latest.status === "failed" && (latest.created_at || "") > (item.updated_at || "")) return { state: "failed", job: latest };
  return { state: "idle", job: null };
}

