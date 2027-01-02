// Channel posts (Studio v8): names, statuses, tagged links and the text to copy. Pure helpers.
// The tags match the engine (marketing/engine/src/utm.js, one definition; test/v8.test.mjs compares them).
export const CHANNELS = [
  { key: "linkedin", label: "LinkedIn post", short: "LinkedIn", source: "linkedin", medium: "social" },
  { key: "newsletter", label: "Groundwork issue", short: "Newsletter", source: "groundwork", medium: "newsletter" },
  { key: "carousel", label: "carousel", short: "Carousel", source: "linkedin", medium: "social" },
  { key: "instagram", label: "Instagram post and reel", short: "Instagram", source: "instagram", medium: "social" },
];
export const CHANNEL_STATUS = {
  pending_review: { label: "Ready for you", tone: "brand" }, changes_requested: { label: "Sent back", tone: "warn" }, approved: { label: "Approved", tone: "ok" },
  posted: { label: "Posted", tone: "info" }, failed: { label: "Did not go out", tone: "danger" }, cancelled: { label: "Dropped", tone: "neutral" },
};
const HOSTS = { linkedin: ["linkedin.com", "lnkd.in"], carousel: ["linkedin.com", "lnkd.in"], instagram: ["instagram.com"] };
/** Why a pasted link can't be this channel's post, or null. The database checks the same (channel_link_check). */
export function linkProblem(channel, link) {
  let u; try { u = new URL(String(link).trim()); } catch { return "Paste the full link, starting with https://"; }
  if (u.protocol !== "https:") return "Paste the full link, starting with https://";
  const hosts = HOSTS[channel];
  return !hosts || hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? null : `This should be a link on ${hosts[0]}.`;
}
export function channelLink(channel, slug) {
  const c = CHANNELS.find((x) => x.key === channel);
  return `https://www.dhitiservices.com/blog/${slug}/?utm_source=${c.source}&utm_medium=${c.medium}&utm_campaign=${slug}`;
}
/** Everything a person needs on the clipboard to post this channel by hand. */
export function channelText(post, link) {
  const b = post.body || {};
  if (post.channel === "linkedin") return [b.text, "", "First comment:", b.first_comment, link].join("\n");
  if (post.channel === "newsletter") return [b.title, b.subtitle, "", b.intro, ...(b.sections || []).flatMap((s) => ["", s.heading, s.text]), "", b.closing, link].join("\n");
  if (post.channel === "carousel") return [b.text, link, "", ...(b.slides || []).map((s, i) => `Slide ${i + 1}: ${s.heading}\n${s.text}`)].join("\n");
  return [b.caption, "", `Bio link: ${link}`, "", `Reel hook: ${b.reel?.hook || ""}`, ...(b.reel?.shots || []).map((s, i) => `Shot ${i + 1} (${s.seconds} s): ${s.say}\n  Show: ${s.show}\n  On screen: ${s.screen || "-"}`)].join("\n");
}
