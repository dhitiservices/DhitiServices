// AI Team registry (v6.6; DESIGN-V7 3.14): code, not data. Kept apart from lib/agents.js so the shell (sidebar presence,
// More sheet) can show the helpers' avatars without pulling site.js, market.js and the rest into the main chunk.
// hue: the avatar gradient (from = to lightened about 15% in OKLCH; the glyph keeps at least 3:1 against the midpoint).
// The blog writer is warm ink with a coral pen, never Dhiti red: a red avatar in the sidebar would be one more red.
import { PenLine, Send, UsersRound, Gauge, HardDrive, Clapperboard, Linkedin, Radar, Newspaper } from "lucide-react";

export const AGENT_STATUS = {
  working: { label: "Working", tone: "ok" },
  waiting: { label: "Waiting for you", tone: "brand" },
  setup: { label: "Waiting for setup", tone: "warn" },
  paused: { label: "Paused", tone: "neutral" },
  planned: { label: "Planned", tone: "info" },
  attention: { label: "Needs attention", tone: "danger" },
};

/** The registry. `status` is the plan; the page shows the live state (agentView) on top of it. */
export const AGENTS = [
  {
    key: "blog-writer", name: "Blog writer", icon: PenLine, hue: { from: "#4A4D57", to: "#15161A", glyph: "#FF8A7C" }, tile: "orange", status: "active",
    does: "Reads the news each week, plans the topics and writes the blogs. Fixes the ones you send back.",
    schedule: "New blogs every Monday. Blogs you send back are fixed every day.",
    reads: ["Studio's work log (weekly and fix-up runs)", "Blogs waiting in Review"],
  },
  {
    key: "publisher", name: "Publisher", icon: Send, hue: { from: "#F0862A", to: "#C85A06" }, tile: "teal", status: "active",
    does: "Puts each blog you approved live on the website at its planned time.",
    schedule: "Checks every 30 minutes for blogs that are due.",
    reads: ["Studio's work log (posting runs)", "Approved and live blogs"],
  },
  {
    key: "lead-researcher", name: "Lead researcher", subtitle: "Sales Intelligence", icon: UsersRound, hue: { from: "#8F74F0", to: "#5A3BD0" }, tile: "purple", status: "active",
    does: "Finds travel companies that may need Dhiti, with dated public facts. You decide who Sales sees.",
    schedule: "In batches. Each batch shows up under Leads as New.",
    reads: ["Leads (companies)", "Lead history"],
  },
  {
    key: "website-monitor", name: "Website & SEO monitor", icon: Gauge, hue: { from: "#1FB394", to: "#0B7F6E" }, tile: "green", status: "active",
    does: "Checks the website every day (search, speed, broken links, uptime) and writes a report every Monday.",
    schedule: "Every day. The weekly report is built on Monday.",
    reads: ["Daily website checks", "Website issues"],
  },
  {
    key: "storage", name: "Storage clean-up", icon: HardDrive, hue: { from: "#9A928C", to: "#6A6460" }, tile: "gray", status: "active",
    does: "Deletes old copies of files nobody needs, so storage doesn't fill up.",
    schedule: "Every night at about 2:10 am.",
    reads: ["Clean-up log", "Storage used (measured)"],
  },
  {
    key: "media-maker", name: "Video, graphics and carousel maker", icon: Clapperboard, hue: { from: "#E8558F", to: "#B8245A" }, tile: "pink", status: "paused",
    does: "Makes reels, graphics and carousels from each blog.",
    schedule: "With the blogs, every Monday (when switched on).",
    reads: ["Settings (paused formats)", "Reels, graphics and carousels"],
  },
  {
    key: "linkedin", name: "LinkedIn poster", icon: Linkedin, hue: { from: "#5B8FF0", to: "#2458C8" }, tile: "blue", status: "paused",
    does: "Posts each live blog on the Dhiti Services LinkedIn page, after you OK the post.",
    schedule: "At the time you approve, once LinkedIn is connected.",
    reads: ["LinkedIn connection", "LinkedIn posts"],
  },
  {
    // v6.10 (UI-SPEC "V6.10 Market page"): Module 3, the helper called Scout.
    key: "market-watch", name: "Market & competitor watch", nick: "Scout", subtitle: "Scout · Market & Competitor Intelligence", icon: Radar, hue: { from: "#2BB0CC", to: "#0E7487" }, tile: "teal", status: "active", module: "Module 3",
    does: "Watches up to 8 competitors you confirm and the travel market. Writes a short brief every Monday, with sources, and suggests blog topics and lead searches.",
    schedule: "Competitor pages are checked every day. The brief is written every Monday.",
    reads: ["Competitors you confirmed or that wait for you", "Weekly market briefs", "Opportunities"],
  },
  {
    // v6.11 (UI-SPEC "V6.11 Reports page"): Module 4, the helper called Strategist.
    key: "digest", name: "Weekly digest & monthly leadership report", nick: "Strategist", subtitle: "Strategist · Reports", icon: Newspaper, hue: { from: "#D9A21A", to: "#A36F00" }, tile: "yellow", status: "active", module: "Module 4",
    does: "Writes a weekly digest every Monday and a monthly report for leadership on the 1st, in English with a 5-line Marathi summary. Every number is counted from Studio's own records.",
    schedule: "Weekly digest every Monday. Monthly report on the 1st of the month.",
    reads: ["Digests written so far"],
  },
];
export const AGENT_BY_KEY = Object.fromEntries(AGENTS.map((a) => [a.key, a]));
