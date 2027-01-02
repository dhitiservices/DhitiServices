// AI Team registry (v6.6; DESIGN-V7 3.14): code, not data. Kept apart from lib/agents.js so the shell (sidebar presence,
// More sheet) can show the helpers' avatars without pulling site.js, market.js and the rest into the main chunk.
// hue: the avatar gradient (from = to lightened about 15% in OKLCH; the glyph keeps at least 3:1 against the midpoint).
// The blog writer is warm ink with a coral pen, never Dhiti red: a red avatar in the sidebar would be one more red.
import { PenLine, Send, UsersRound, Gauge, HardDrive, Clapperboard, Linkedin, Radar, Newspaper } from "lucide-react";
import { JOBS } from "./truth.js";

export const AGENT_STATUS = {
  working: { label: "Working", tone: "ok" },
  waiting: { label: "Waiting for you", tone: "brand" },
  stopped: { label: "Not running", tone: "warn" }, // the newest record is older than the job's rhythm (lib/truth.js)
  quiet: { label: "No recent work", tone: "neutral" },
  unknown: { label: "Not known", tone: "neutral" }, // not loaded, or the records can't tell
  setup: { label: "Waiting for setup", tone: "warn" },
  paused: { label: "Paused", tone: "neutral" },
  planned: { label: "Planned", tone: "info" },
  attention: { label: "Needs attention", tone: "danger" },
};

/** The registry. `status` is the plan; the page shows the live state (agentView) on top of it. */
export const AGENTS = [
  {
    key: "blog-writer", name: "Blog writer", icon: PenLine, hue: { from: "#4A4D57", to: "#15161A", glyph: "#FF8A7C" }, tile: "orange", status: "active",
    does: "Reads the news, plans the topics and writes the blogs. Fixes the ones you send back.",
    schedule: `${JOBS.writing.rule} ${JOBS.fixes.rule}`,
    reads: ["Studio's work log (weekly and fix-up runs)", "Blogs waiting in Review"],
  },
  {
    key: "publisher", name: "Publisher", icon: Send, hue: { from: "#F0862A", to: "#C85A06" }, tile: "teal", status: "active",
    does: "Puts each blog you approved live on the website.",
    schedule: JOBS.publish.rule,
    reads: ["Studio's work log (posting runs)", "Approved and live blogs"],
  },
  {
    key: "lead-researcher", name: "Lead researcher", subtitle: "Sales Intelligence", icon: UsersRound, hue: { from: "#8F74F0", to: "#5A3BD0" }, tile: "purple", status: "active",
    does: "Finds travel companies that may need Dhiti, with dated public facts. You decide who Sales sees.",
    schedule: "In batches, with no fixed day. Each batch shows up under Leads as New.",
    reads: ["Leads (companies)", "Lead history"],
  },
  {
    key: "website-monitor", name: "Website & SEO monitor", icon: Gauge, hue: { from: "#1FB394", to: "#0B7F6E" }, tile: "green", status: "active",
    does: "Checks the website (search, speed, broken links, uptime) and writes a weekly report.",
    schedule: JOBS.site.rule,
    reads: ["Website checks", "Website issues"],
  },
  {
    key: "storage", name: "Storage clean-up", icon: HardDrive, hue: { from: "#9A928C", to: "#6A6460" }, tile: "gray", status: "active",
    does: "Deletes old copies of files nobody needs, so storage doesn't fill up.",
    schedule: JOBS.storage.rule,
    reads: ["Clean-up log", "Storage used (measured)"],
  },
  {
    key: "media-maker", name: "Video, graphics and carousel maker", icon: Clapperboard, hue: { from: "#E8558F", to: "#B8245A" }, tile: "pink", status: "paused",
    does: "Makes reels, graphics and carousels from each blog.",
    schedule: "With the blogs, when its formats are switched on in Settings.",
    reads: ["Settings (paused formats)", "Reels, graphics and carousels"],
  },
  {
    key: "linkedin", name: "LinkedIn poster", icon: Linkedin, hue: { from: "#5B8FF0", to: "#2458C8" }, tile: "blue", status: "paused",
    does: "Posts live blogs on the Dhiti Services LinkedIn page, after you OK the post.",
    schedule: "Meant to post at the time you approve, once LinkedIn is connected.",
    reads: ["LinkedIn connection", "LinkedIn posts"],
  },
  {
    // v6.10 (UI-SPEC "V6.10 Market page"): Module 3, the helper called Scout.
    key: "market-watch", name: "Market & competitor watch", nick: "Scout", subtitle: "Scout · Market & Competitor Intelligence", icon: Radar, hue: { from: "#2BB0CC", to: "#0E7487" }, tile: "teal", status: "active", module: "Module 3",
    does: "Watches up to 8 competitors you confirm and the travel market. Writes a short weekly brief with sources, and suggests blog topics and lead searches.",
    schedule: "Competitor pages are meant to be checked every Sunday and the brief written every Monday.",
    reads: ["Competitors you confirmed or that wait for you", "Weekly market briefs", "Opportunities"],
  },
  {
    // v6.11 (UI-SPEC "V6.11 Reports page"): Module 4, the helper called Strategist.
    key: "digest", name: "Weekly digest & monthly leadership report", nick: "Strategist", subtitle: "Strategist · Reports", icon: Newspaper, hue: { from: "#D9A21A", to: "#A36F00" }, tile: "yellow", status: "active", module: "Module 4",
    does: "Writes a weekly digest and a monthly report for leadership, in English with a 5-line Marathi summary. Every number is counted from Studio's own records.",
    schedule: "The weekly digest is meant to be written every Monday, the monthly report on the 1st.",
    reads: ["Digests written so far"],
  },
];
export const AGENT_BY_KEY = Object.fromEntries(AGENTS.map((a) => [a.key, a]));
