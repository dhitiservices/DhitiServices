// The needs-you rows (UI-SPEC E.2), shared by Today and the Review done screen, so both always show the same count
// (critique 2 #1: "one count everywhere").
import { useMemo } from "react";
import { FileText, Images, Mic, Linkedin, Lightbulb, HardDrive } from "lucide-react";
import { TYPE_META, voiceoverState } from "./model.js";
import { storageState } from "./learning.js";

export const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;

/**
 * Rows in a fixed order, only non-zero groups. The numbered rows add up exactly to `total` (the one needs-you
 * number: store.needsYou). Failures are listed separately (`failed`): they are shown as the first row of the card but
 * are not part of the headline count (critique 2 #13). Storage has no number.
 */
export function useNeeds(d) {
  return useMemo(() => {
    const review = d.reviewItems || [];
    const blogs = review.filter((i) => i.type === "blog" && i.status === "pending_review");
    const pics = review.filter((i) => i.type !== "blog" && i.status === "pending_review");
    const voice = review.filter((i) => i.status === "awaiting_voiceover" && voiceoverState(i, d.jobs).state !== "rendering");
    const posts = d.postsToOk || [];
    const ideas = d.guidesCount || 0;
    const store = storageState(d.storage, d.settings?.storage_sweep_live === true);
    // Paused formats (v6) never nag: their failures are not listed either.
    const failedItems = d.items.filter((i) => i.status === "failed" && !d.paused?.has(i.type));
    const failedPosts = d.socialPosts.filter((p) => p.status === "failed" || (p.status === "published" && p.comment_status === "failed"));
    const rows = [];
    if (blogs.length) rows.push({ key: "blogs", icon: FileText, count: blogs.length, label: plural(blogs.length, "blog to read", "blogs to read"), to: `/review/${blogs[0].id}`, cta: blogs.length === 1 ? "Start with the blog" : "Start with the blogs", mins: 5 * blogs.length });
    if (pics.length) {
      const one = pics.length === 1 ? pics[0] : null;
      rows.push({ key: "pics", icon: Images, count: pics.length, label: plural(pics.length, "picture or reel to check", "pictures and reels to check"), to: `/review/${pics[0].id}`, cta: one ? (one.type === "video" ? "Watch the reel" : `Check the ${TYPE_META[one.type]?.label.toLowerCase() || "picture"}`) : "Check the pictures", mins: pics.reduce((m, i) => m + (i.type === "video" ? 2 : 1), 0) });
    }
    if (voice.length) rows.push({ key: "voice", icon: Mic, count: voice.length, label: plural(voice.length, "reel needs your voice", "reels need your voice"), to: `/review/${voice[0].id}`, cta: "Record your voice", mins: 5 * voice.length });
    if (posts.length) rows.push({ key: "posts", icon: Linkedin, count: posts.length, label: plural(posts.length, "LinkedIn post to OK", "LinkedIn posts to OK"), to: `/review/${posts[0].blog_item_id}?filter=all&focus=linkedin`, cta: posts.length === 1 ? "Check the LinkedIn post" : "Check the LinkedIn posts", mins: posts.length });
    // Guide changes and suggested lessons are one list now (critique 2 #7), so one row with one count.
    if (ideas) rows.push({ key: "guides", icon: Lightbulb, count: ideas, label: plural(ideas, "suggestion from your reviews", "suggestions from your reviews"), to: "/lessons", cta: ideas === 1 ? "Look at the suggestion" : "Look at the suggestions", mins: ideas });
    if (store?.level === "alert") rows.push({ key: "storage", icon: HardDrive, label: "Storage is almost full", to: "/published?files=1", cta: "Free up space", mins: 0 });

    // Something went wrong: its own row, named for the exact problem, that opens it (focus=problem scrolls to it).
    const k = failedItems.length + failedPosts.length;
    let failed = null;
    if (k) {
      const item = failedItems[0];
      const post = failedPosts[0];
      const what = k > 1
        ? plural(k, "thing went wrong", "things went wrong")
        : item ? `The ${TYPE_META[item.type]?.label.toLowerCase() || "piece"} couldn't be made`
          : post.status === "failed" ? "The LinkedIn post didn't go out" : "The LinkedIn comment didn't go out";
      // Say only what this failure really holds up.
      const why = k > 1 ? "Each one shows what happened and how to try again."
        : item ? "It can't be reviewed until it is made again."
          : post.status === "failed" ? "The blog is live. Only its LinkedIn post is missing."
            : "The LinkedIn post is out. Only the first comment with the link is missing.";
      failed = {
        why,
        count: k,
        label: what,
        action: k > 1 ? "Look" : "Try again",
        to: item ? `/review/${item.id}?filter=changes&focus=problem` : `/review/${post.blog_item_id}?filter=all&focus=problem`,
      };
    }
    const total = rows.reduce((t, r) => t + (r.count || 0), 0);
    const mins = rows.reduce((t, r) => t + r.mins, 0);
    return { rows, total, mins, failed };
  }, [d.reviewItems, d.jobs, d.postsToOk, d.guidesCount, d.storage, d.settings, d.items, d.socialPosts, d.paused]);
}
