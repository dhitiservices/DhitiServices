// Demo fixtures. Only bundled when __DEMO__ is true (vite dev, or VITE_DEMO=1); never in production builds.
// Media paths starting with "demo/" resolve to /demo-media/<file> (not committed: copy sample stock there locally).
import { addDays, weekStartIST, countWords } from "../lib/format.js";

const at = (ymd, hhmm = "10:00") => new Date(`${ymd}T${hhmm}:00+05:30`).toISOString();
const ago = (mins) => new Date(Date.now() - mins * 60000).toISOString();
let n = 0;
const id = (p) => `${p}-${String(++n).padStart(4, "0")}-demo-${Math.random().toString(16).slice(2, 10)}`;

/* ---------- typographic slide/graphic renders (SVG data URIs) ---------- */
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function wrap(text, max) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > max) { lines.push(line.trim()); line = w; } else line += " " + w;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}
const FONT = "-apple-system, BlinkMacSystemFont, 'Inter', 'Helvetica Neue', Arial, sans-serif";
function svgUri(svg) { return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; }

function slideSvg({ w = 1080, h = 1350, kind, eyebrow, headline, body, stat, index, total, dark }) {
  const bg = dark
    ? `<defs><radialGradient id="g" cx="100%" cy="0%" r="90%"><stop offset="0" stop-color="#EE0800" stop-opacity=".75"/><stop offset=".6" stop-color="#EE0800" stop-opacity="0"/></radialGradient></defs><rect width="${w}" height="${h}" fill="#15161A"/><rect width="${w}" height="${h}" fill="url(#g)"/>`
    : `<rect width="${w}" height="${h}" fill="#FAF7F2"/><rect x="0" y="0" width="${w}" height="14" fill="#EE0800"/>`;
  const ink = dark ? "#FFFFFF" : "#15161A";
  const soft = dark ? "rgba(255,255,255,.7)" : "#3a3d45";
  const pad = 96;
  let y = kind === "cover" ? h * 0.42 : 300;
  const parts = [];
  parts.push(`<text x="${pad}" y="${pad + 40}" font-family="${FONT}" font-size="30" font-weight="700" letter-spacing="3" fill="${dark ? "#FF7A66" : "#EE0800"}">${esc((eyebrow || "").toUpperCase())}</text>`);
  if (stat) {
    parts.push(`<text x="${pad}" y="${y + 120}" font-family="${FONT}" font-size="200" font-weight="800" letter-spacing="-8" fill="${dark ? "#FF3322" : "#EE0800"}">${esc(stat)}</text>`);
    y += 230;
  }
  const hl = wrap(headline, kind === "cover" ? 16 : 20);
  const size = kind === "cover" ? 96 : 72;
  hl.forEach((l, i) => parts.push(`<text x="${pad}" y="${y + i * size * 1.08}" font-family="${FONT}" font-size="${size}" font-weight="800" letter-spacing="-2.5" fill="${ink}">${esc(l)}</text>`));
  y += hl.length * size * 1.08 + 40;
  if (body) wrap(body, 40).forEach((l, i) => parts.push(`<text x="${pad}" y="${y + i * 52}" font-family="${FONT}" font-size="36" font-weight="500" fill="${soft}">${esc(l)}</text>`));
  parts.push(`<text x="${pad}" y="${h - pad + 10}" font-family="${FONT}" font-size="34" font-weight="800" letter-spacing="-1" fill="${ink}">dhiti</text>`);
  if (total) parts.push(`<text x="${w - pad}" y="${h - pad + 10}" text-anchor="end" font-family="${FONT}" font-size="28" font-weight="600" fill="${soft}">${index}/${total}</text>`);
  return svgUri(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg}${parts.join("")}</svg>`);
}

/* ---------- content ---------- */
const ADM_MD = `Illustrative example: it is 6:40 pm on a Friday, and an airline debit memo lands in the inbox of a mid-sized agency. The fare was right when it was ticketed. The fare basis was not. Nobody noticed in time, and by then the ticket could not be voided.

**A second look, at the right time, catches what the first person misses.**

## Why ADMs keep coming back

IATA describes BSP as a system designed to simplify how accredited agents sell, report and remit ticket money. Airlines may raise an ADM after a sale is reported in BSP, under their own ADM policy. Common reasons include the wrong fare basis and a reissue without the change penalty. Each BSP airline must publish its [ADM policy](https://www.iata.org/en/programs/settlement-systems/agency-programs/adm/). BSP runs in more than 170 countries and territories, so these rules reach almost every agency that issues tickets.

None of these are hard to catch. They are hard to catch at 6 pm, when the same agent who built the booking is also answering the next call. The person who made the mistake is the person least likely to see it, because they read what they meant to type.

That is why training alone rarely moves the ADM rate. Agents already know the rules. What they lack is a calm, separate moment where someone else checks the work before the void window closes. A void must usually be done on the day the ticket is issued, within the time the airline sets.

## What a second-check desk actually does

A second-check desk is a small team that reviews every ticket within a fixed window after issue. The checks are boring on purpose, and the same every day:

- Fare basis and booking class match the filed fare
- Reissue penalties and residual values are applied correctly
- Duplicate and churned segments are cancelled before ticketing deadlines
- Tour codes and endorsements match the corporate or consolidator deal
- Names match the passport format the airline expects

The desk does not rebook or reprice. When it finds a problem, it flags the ticket to the issuing agent with the fix written out, and the agent corrects it while the ticket can still be voided or reissued for free. The desk owns the check; the agent owns the booking.

## Who should sit on the desk

The best second-check reviewers are not the fastest ticketing agents. They are the most patient ones. Look for people who enjoy reading a fare rule twice, who keep their own notes on airline quirks, and who are comfortable telling a senior colleague that a ticket is wrong.

Start with two people. One reviews the morning batch and one the afternoon batch, and they cover for each other. Rotating a ticketing agent onto the desk for one week a quarter also helps: they come back to the counter with a sharper eye for the errors they used to make.

## The numbers that matter

Illustrative example: an agency issuing 1,800 tickets a month with a 0.6% ADM rate and an average memo of ₹9,500 receives about 11 memos and loses roughly ₹1.03 lakh a month. Halving the rate saves more than ₹6 lakh a year, which pays for a two-person desk several times over, before counting the hours spent disputing memos.

The savings are not only financial. Every ADM dispute takes an agent away from selling, and every memo that reaches a corporate client's invoice costs trust that is slow to rebuild.

There is also a compounding effect. Each memo the desk prevents is one fewer dispute to research, one fewer conversation with the airline's revenue accounting team, and one fewer adjustment to explain at month-end close. An agency can dispute an ADM within the period in the airline's policy, but every dispute takes time that could go to work that grows the business.

## How to start in two weeks

1. Pull the last six months of ADMs and tag each one by cause, then look for the few causes that come up most.
2. Write a one-page checklist for those top five causes only. Resist the urge to cover every rule on day one.
3. Review tickets issued late in the day first, while there is still time to void them.
4. Agree a simple handover: the desk flags, the issuing agent fixes, the desk confirms the fix in the same thread.
5. Share a weekly one-page report with the ticketing team that shows what was caught, not who made the error.

## Common mistakes when setting one up

The most common mistake is making the desk feel like an audit. If agents see flags as blame, they stop asking questions and start hiding small fixes. Keep the weekly report about patterns and keep individual feedback private and specific.

The second mistake is checking too late. A review that happens the next morning finds errors that can no longer be voided. Set a window, four hours from issue is a good start, and measure the desk against it.

The third is letting the checklist grow without limit. Add a new check only when a new cause shows up in the memos twice.

## What to measure

Track three numbers every week: ADM count, ADM value, and the time from issue to check. A ticket checked on the day of issue can usually still be voided, so the share of tickets checked inside that window is the number to watch. Add a fourth, the number of flags per hundred tickets, to see whether training at the counter is working.

Review the numbers with the ticketing team once a month, and close the loop on every pattern: if one airline's reissue rules keep causing flags, write a short guide for that airline and pin it where agents issue tickets.

## The short version

A second-check desk is cheap, calm work. Done every day, inside the void window, with a short checklist and a blame-free report, it catches avoidable memos before they cost money.

Dhiti supports travel agencies with ticketing, finance and reporting, with more than 200 trained specialists. If debit memos are quietly eating your margin, we would be glad to help you set up a second-check desk.`;

const ROOMING_MD = `Illustrative example: the group lands in Jaipur at 11 am. The hotel has 22 rooms blocked. The rooming list says 24. Two couples are standing in the lobby with their luggage, and somebody is going to spend the afternoon on the phone.

**A rooming list is only as good as the last time someone checked it against the hotel.**

## The 48-hour window

Most hotel group desks want final names 48 to 72 hours before arrival. That is also when late changes pile up: a guest drops out, two colleagues decide to share, a family adds a child, a VIP asks for a suite. Every change made after the list is sent creates a gap between what the agency believes and what the hotel has loaded.

The fix is not a better spreadsheet. It is a fixed routine inside that window, run the same way for every group, whether it is a 12-person incentive trip or a 300-guest wedding.

The routine matters more as groups get larger. A 12-person trip can survive one wrong room because the coordinator can fix it in person. A 300-guest wedding spread across two hotels cannot, because every wrong room becomes a queue at the front desk and a call to the family that booked it.

## Why lists drift

Rooming lists drift for three reasons. First, changes arrive through different channels: email, WhatsApp, a call to the sales manager. Second, the hotel's system holds the list in its own format, so every update is retyped by someone at the property. Third, nobody owns the final comparison between the two versions.

Hotel associations such as the [American Hotel and Lodging Association](https://www.ahla.com/) publish group booking guidance that says the same thing in different words: one source of truth, one owner, and written confirmation of every change.

Each of these is small on its own. Together they explain why a list that was perfect on Monday is wrong by Thursday, even when everyone involved is careful.

## The checklist

Run this checklist at 72 hours, again at 48 hours, and once more the evening before arrival:

- Names exactly as on the ID each guest will show at check-in
- Room type and bedding for every pair, not just the room count
- Arrival and departure dates per guest, not per group
- Children, extra beds and accessible rooms flagged clearly
- Special requests copied into the hotel's own format, word for word
- Billing instructions per room: what the group pays and what the guest pays

Each run ends with the same step: ask the hotel to send its version back, and compare it line by line with yours.

## Who owns it

One named coordinator owns each group from contract to checkout, with a named back-up who has read the file. The coordinator is the only person who sends changes to the hotel. Everyone else, including sales, sends changes to the coordinator.

This sounds slow. It is the opposite. When one person holds the list, a change takes one message instead of three, and the hotel learns that a message from that coordinator is always final.

The back-up matters as much as the owner. Groups do not wait for holidays or sick days, and a back-up who has never opened the file is no back-up at all. Ask the back-up to run the 48-hour checklist once for every group, so they know the file before they ever need it.

## Handling late changes

Late changes are normal, so plan for them instead of fighting them. Agree a cut-off with the client, usually 24 hours before arrival, after which changes are handled on site. Keep two or three rooms on a flexible hold where the contract allows it. Log every late change with the time it was sent and the name of the person at the hotel who confirmed it.

Illustrative example: a 40-room wedding group with six late changes and no change log can easily lose an hour at check-in. The same group with a log and a confirmed list from the hotel checks in during the welcome drink.

Share the cut-off with the client in writing when the contract is signed, and repeat it in the reminder you send a week before arrival. Clients rarely object to a clear rule; they object to surprises at the front desk. A short note that explains how on-site changes will be handled, and who to call, turns a late change from a crisis into a routine request.

## What to measure

Measure three things for every group: the number of differences found at each checklist run, the number of guests who had a problem at check-in, and the time from arrival to the last key handed over. The first number should fall from run to run. The second should be zero. The third is the one the client remembers.

Review these numbers after every large group, not only when something goes wrong. Patterns appear quickly: a hotel that always loses bedding requests, a sales channel that sends changes late, a type of group that always adds guests in the last day. Each pattern becomes one more line on the checklist, or one more conversation with the hotel before the next contract is signed.

## Working with the hotel

The hotel's group coordinator is on your side, but they are juggling many groups at once. Make their job easy: send changes in the hotel's format, number every version, and never send a full list when only one line changed. A short call the day before arrival, walking through the final list together, saves more time than any email.

After checkout, send the hotel a short thank-you with two or three notes on what worked and what did not. Coordinators remember the agencies that make their job easier, and that goodwill pays back the next time you need a late room on a sold-out night.

## The short version

Check twice, send once, and confirm in writing. One owner, one list, one comparison against the hotel's own version at 72 hours, 48 hours and the night before. That routine turns check-in from a scramble into a welcome.`;

const SUPPORT_MD = `Illustrative example: a customer writes in at 9 pm asking why their refund has not arrived. The answer is in three systems. The agent who knows all three has gone home, and the agent on shift sends a polite holding reply. The customer writes again the next morning, a little less politely.

**Support quality is a process problem long before it is a people problem.**

## Where the cost hides

Support costs rarely sit where the budget says they do. The visible cost is headcount. The hidden costs are repeat contacts, escalations to senior staff, and refunds or goodwill credits issued simply to stop a complaint. Each repeat contact costs roughly as much as the first one and earns nothing.

Research from groups such as [Gartner's customer service practice](https://www.gartner.com/en/customer-service-support) has shown for years that customers value low effort more than delight. A customer who gets a complete answer the first time is more loyal than one who gets a friendly answer twice.

The costs also show up outside support. Sales teams spend time calming clients who should never have needed calming. Finance teams process refunds and credits that a clear first answer would have avoided. Senior staff spend evenings on escalations instead of on the work they were hired for. When these costs are added up, the true price of a weak support process is often twice the line in the budget.

Start by pricing one repeat contact. Multiply the average handling time by the loaded cost of an agent hour, then add the share of repeats that become escalations. The number is usually large enough to justify fixing the top three causes immediately.

## What repeat contacts tell you

Every repeat contact is a free diagnosis. Tag them for two weeks and the causes appear quickly: a status that is not visible to agents, a policy that agents interpret differently, a handover between teams that drops the context. These are process gaps, and no amount of coaching fixes them.

Illustrative example: a travel support team handling 6,000 contacts a month finds that 1,100 are repeats about refund status. Giving agents read access to the refund tracker removes most of them within a month.

## Why stable teams answer better

Product knowledge in travel and hospitality is deep and specific: fare rules, supplier policies, payment flows, local exceptions. It takes months to build and leaves the moment an experienced agent does. Teams with high attrition are permanently re-learning the same lessons.

Stable teams compound. An agent in their second year has seen most edge cases and knows which colleague to ask about the rest. They also write better notes, which makes the next agent faster.

Stability also changes how agents treat customers. An agent who expects to be in the same role next year cares about the reputation of the team and the quality of the notes they leave behind. An agent who expects to leave in three months optimises for closing the ticket in front of them.

Stable teams also onboard new colleagues faster. A new agent sitting next to someone with two years of context learns in weeks what would otherwise take months, and the team's quality holds steady through the change instead of dipping every time someone joins.

## What a rural team changes

Rural operations teams tend to stay longer, because good jobs are scarcer and closer to home. That stability gives a support operation time to build real product knowledge, to document it, and to keep quality steady through peak season without a hiring scramble.

Lower living costs also mean a team can be staffed for quality rather than squeezed for volume. Agents get time to finish a case properly instead of closing it fast.

Dhiti's own teams work from Pune district, and the pattern is consistent: agents who have handled a supplier's quirks for a year resolve those cases in one reply, where a new agent would escalate. That is not a talent difference; it is the value of time in the role, protected by low attrition.

## Designing for first-contact resolution

First-contact resolution is designed, not demanded. Give agents the access they need to answer without escalating. Write short, current answers for the twenty questions that make up most of the volume. Define clear ownership for every handover, so a case never waits in a shared inbox. Review a small sample of closed cases every week, and fix the process behind each miss.

## Writing answers agents trust

A knowledge base only helps if agents believe it. Keep each answer short, dated and owned by a named person. Write it in the words customers use, not the words of the internal system. Delete answers that are out of date rather than leaving them with a warning, because one wrong answer teaches agents to stop looking. Review the top twenty answers every month, and ask the agents who use them most to suggest changes. When agents see their suggestions published within a week, they start contributing more, and the knowledge base becomes a shared tool instead of a manager's document.

Illustrative example: a team that rewrites its ten most-used refund answers in plain language, with the exact steps and the expected timelines, typically sees fewer escalations within a few weeks, because agents can answer with confidence instead of passing the case upward.

## What to measure

Track the repeat-contact rate, first-contact resolution, and time to full resolution, not just first reply. Add a weekly sample of quality reviews scored against a simple rubric: was the answer correct, complete, and clear? Share the patterns with the whole team and the individual notes privately.

Resist the pull of speed metrics alone. A team that is measured only on first reply time learns to send fast, empty replies. A team measured on resolution learns to send complete ones. Look at both together, and when they disagree, trust resolution.

## The short version

Good support is designed, not hired. Fix the process gaps that create repeat contacts, keep the team stable long enough to build real knowledge, and measure resolution rather than speed. Quality follows, and cost falls with it.`;


/* ---------- fact lists (body.claims) for the sample blogs ---------- */
// Every claim_text is copied word for word from its blog, as the engine requires. The quotes are SAMPLE text written
// for this demo (the source titles say "Sample:"), so a screenshot never puts made-up words in a real organisation's
// mouth. Each quote says the same thing as its claim: that is the standard the owner checks.
const C = (id, claim_text, source_title, source_url, quote, extra = {}) => ({ id, claim_text, source_title, source_url, quote, kind: "fact", verified: true, fetched_at: "2026-11-23T09:12:00Z", match: "exact", ...extra });
const BSP = "https://www.iata.org/en/services/finance/bsp/";
const ADMP = "https://www.iata.org/en/programs/settlement-systems/agency-programs/adm/";
const ADM_CLAIMS = [
  { id: "e0", kind: "illustrative", verified: true, claim_text: "Illustrative example: it is 6:40 pm on a Friday, and an airline debit memo lands in the inbox of a mid-sized agency." },
  C("c1", "IATA describes BSP as a system designed to simplify how accredited agents sell, report and remit ticket money.", "Sample: IATA, Billing and Settlement Plan", BSP, "BSP is a system designed to facilitate and simplify the selling, reporting and remitting procedures of IATA Accredited Passenger Sales Agents."),
  C("c2", "Airlines may raise an ADM after a sale is reported in BSP, under their own ADM policy.", "Sample: IATA, ADM policy guidance", ADMP, "Airlines may issue ADMs for transactions after they are reported in BSP, according to their own ADM policy."),
  C("c3", "Common reasons include the wrong fare basis and a reissue without the change penalty.", "Sample: IATA, ADM policy guidance", ADMP, "Common reasons include incorrect fare calculation and the use of an incorrect fare basis.", { extra_quotes: [{ source_title: "Sample: IATA, ADM policy guidance", source_url: ADMP, quote: "Failure to collect applicable change penalties on reissued tickets may result in an ADM." }] }),
  C("c4", "Each BSP airline must publish its ADM policy.", "Sample: IATA, ADM policy guidance", ADMP, "Each BSP airline must publish its ADM policy and make it available to agents."),
  C("c5", "BSP runs in more than 170 countries and territories, so these rules reach almost every agency that issues tickets.", "Sample: IATA, Billing and Settlement Plan", BSP, "BSP operates in over 170 countries and territories and covers the large majority of agency ticket sales."),
  C("c6", "A void must usually be done on the day the ticket is issued, within the time the airline sets.", "Sample: IATA, BSP manual for agents", BSP, "A void must be processed within the period set by the airline, usually the same day of issue."),
  C("c7", "An agency can dispute an ADM within the period in the airline's policy, but every dispute takes time that could go to work that grows the business.", "Sample: IATA, ADM policy guidance", ADMP, "The agent may dispute the ADM within the dispute period stated in the airline's ADM policy."),
  { id: "d1", kind: "dhiti", claim_text: "Dhiti supports travel agencies with ticketing, finance and reporting, with more than 200 trained specialists.", phrase: "more than 200 trained specialists", verified: true },
  { id: "a1", kind: "advice", claim_text: "Review tickets issued late in the day first, while there is still time to void them.", note: "Our own process step, not a measured fact.", verified: true },
  { id: "e1", kind: "illustrative", verified: true, claim_text: "Illustrative example: an agency issuing 1,800 tickets a month with a 0.6% ADM rate and an average memo of ₹9,500 receives about 11 memos and loses roughly ₹1.03 lakh a month." },
];
const ROOMING_CLAIMS = [
  { id: "r0", kind: "illustrative", verified: true, claim_text: "Illustrative example: the group lands in Jaipur at 11 am." },
  C("r1", "Most hotel group desks want final names 48 to 72 hours before arrival.", "Sample: hotel group booking guide", "https://www.ahla.com/", "Final rooming lists are typically due 48 to 72 hours before arrival."),
  C("r2", "Hotel associations such as the American Hotel and Lodging Association publish group booking guidance that says the same thing in different words: one source of truth, one owner, and written confirmation of every change.", "Sample: hotel group booking guide", "https://www.ahla.com/", "Keep one master list, designate one point of contact, and confirm every change in writing."),
  { id: "r3", kind: "illustrative", verified: true, claim_text: "Illustrative example: a 40-room wedding group with six late changes and no change log can easily lose an hour at check-in." },
];
const SUPPORT_CLAIMS = [
  { id: "s0", kind: "illustrative", verified: true, claim_text: "Illustrative example: a customer writes in at 9 pm asking why their refund has not arrived." },
  C("s1", "Research from groups such as Gartner's customer service practice has shown for years that customers value low effort more than delight.", "Sample: customer service research summary", "https://www.gartner.com/en/customer-service-support", "Customer effort is a stronger driver of loyalty than delight."),
  C("s2", "Each repeat contact costs roughly as much as the first one and earns nothing.", "Sample: customer service research summary", "https://www.gartner.com/en/customer-service-support", "", { verified: false, match: null }),
  C("s3", "When these costs are added up, the true price of a weak support process is often twice the line in the budget.", "Travel trade forum thread", "https://example.com/forum/support", "", { verified: false, fetched_at: null, match: null }),
  { id: "s4", kind: "illustrative", verified: true, claim_text: "Illustrative example: a travel support team handling 6,000 contacts a month finds that 1,100 are repeats about refund status." },
];

const ADM_CAPTION = `An airline debit memo can land long after the ticket was issued, when it can no longer be voided.

A second look, at the right time, catches what the first person misses.

A small second-check desk reviews every ticket on the day it is issued, while it can usually still be voided. The checks are boring on purpose:

1. Fare basis and booking class match the filed fare
2. Reissue penalties are applied correctly
3. Duplicate segments are cancelled before the ticketing deadline
4. Tour codes and endorsements match the deal
5. Names match the passport format

The desk flags, the issuing agent fixes, and the desk confirms the fix in the same thread. No blame, just a weekly note of what was caught.

We wrote up how to set one up in two weeks, who should sit on the desk, and the numbers to track.

Full guide in the first comment.

#TravelOperations #AirlineTicketing #BackOffice`;

const ROOMING_CAPTION = `Two couples standing in a hotel lobby with their bags is what a wrong rooming list looks like.

A rooming list is only as good as the last time someone checked it against the hotel.

A good group desk runs the same short checklist at 72 hours, at 48 hours and the night before arrival. Each run ends the same way: ask the hotel for its version and compare it line by line.

One named coordinator owns each group. Everyone else, sales included, sends changes to that person.

The full 48-hour checklist is in the first comment.

#HotelOperations #GroupTravel #MICE`;

/* ---------- creatives: each one says only what its own blog says ---------- */
const CAROUSELS = {
  adm: {
    slides: [
      { kind: "point", eyebrow: "Why memos come", headline: "Airlines can raise an ADM after a sale is reported", body: "Each airline follows its own ADM policy." },
      { kind: "point", eyebrow: "Step 1", headline: "Check every ticket on the day it is issued", body: "While it can usually still be voided." },
      { kind: "point", eyebrow: "Step 2", headline: "Write a checklist for your top five causes", body: "Fare basis, reissues, duplicates, tour codes, names." },
      { kind: "quote", eyebrow: "The rule", headline: "A second look catches what the first person misses.", body: "" },
    ],
    linkedin: "A second look, at the right time, catches what the first person misses. The guide covers the five checks a second-check desk runs every day.",
    instagram: "Save this for your ticketing team.",
    hashtags: ["TravelOperations", "AirlineTicketing", "BackOffice"],
  },
  rooming: {
    slides: [
      { kind: "point", eyebrow: "The window", headline: "Final names are often due 48 to 72 hours out", body: "Check the list at 72 h, 48 h and the night before." },
      { kind: "point", eyebrow: "Step 1", headline: "Check names, rooms and dates for every guest", body: "Not just the room count." },
      { kind: "point", eyebrow: "Step 2", headline: "Ask the hotel for its copy and compare it", body: "Line by line, every time." },
      { kind: "quote", eyebrow: "The rule", headline: "Check twice, send once, confirm in writing.", body: "" },
    ],
    linkedin: "A rooming list is only as good as the last time someone checked it against the hotel. Here is the checklist to run at 72 hours, 48 hours and the night before.",
    instagram: "Save this for your group desk.",
    hashtags: ["HotelOperations", "GroupTravel", "MICE"],
  },
  rates: {
    slides: [
      { kind: "point", eyebrow: "Step 1", headline: "Load rates the day the contract lands", body: "Not the day before the first booking." },
      { kind: "point", eyebrow: "Step 2", headline: "Check each loaded rate against the contract", body: "One person owns the job." },
    ],
    linkedin: "A rate loaded in a hurry is a rate loaded wrong. Load it the day the contract lands, and check it.",
    instagram: "Save this for your rates team.",
    hashtags: ["HotelOperations", "CorporateTravel"],
  },
};
const REELS = {
  adm: {
    caption: "A small desk, same-day checks, fewer avoidable memos.",
    scenes: [
      { duration: 4.5, on_screen_text: "Example: 6:40 pm. An ADM lands.", vo_line: "Picture this. It's six forty on a Friday, and an airline debit memo just landed." },
      { duration: 6, on_screen_text: "One fare basis nobody checked", vo_line: "All for one fare basis that nobody checked in time." },
      { duration: 7, on_screen_text: "Fix: a second-check desk", vo_line: "The fix is boring on purpose. A small desk checks every ticket on the day it is issued." },
      { duration: 6.5, on_screen_text: "Catch it while you can void it", vo_line: "That way, a mistake is caught while the ticket can usually still be voided." },
      { duration: 4, on_screen_text: "dhitiservices.com", vo_line: "Dhiti Services. Calm back-office work, done daily." },
    ],
  },
  rooming: {
    caption: "Check at 72 hours, 48 hours and the night before.",
    scenes: [
      { duration: 4.5, on_screen_text: "Example: two couples, no rooms", vo_line: "Picture this. Two couples in a hotel lobby, and no rooms for them." },
      { duration: 5.5, on_screen_text: "The list changed. The hotel's didn't.", vo_line: "The rooming list changed. The hotel's copy did not." },
      { duration: 7, on_screen_text: "Check at 72 h, 48 h, the night before", vo_line: "So check the list three times: at seventy two hours, at forty eight hours, and the night before." },
      { duration: 6.5, on_screen_text: "Compare it with the hotel's copy", vo_line: "Each time, ask the hotel for its version and compare it line by line." },
      { duration: 4, on_screen_text: "dhitiservices.com", vo_line: "Dhiti Services. Calm back-office work, done daily." },
    ],
  },
};

/* ---------- Leads (v6.4). Every company, person and link here is made up (example.com / .org / .net are reserved
   for examples). Real lead data lives only in Supabase and never in this repo. ---------- */
function buildLeads() {
  const DAY = 86400000;
  const daysAgo = (d) => new Date(Date.now() - d * DAY).toISOString();
  const ymd = (d) => daysAgo(d).slice(0, 10);
  const companies = [];
  const contacts = [];
  const evidence = [];
  const activity = [];
  const part = (points, max, detail) => ({ points, max, detail });
  const lead = (o, ev, people, moves) => {
    const cid = id("lead");
    const [icp, need, svc, timing, data] = o.parts;
    const newest = ev.map((e) => e.published).filter((x) => x != null).sort((a, b) => a - b)[0];
    const c = {
      id: cid, slug: o.slug, name: o.name, website: o.website || null, domain: o.website ? new URL(o.website).hostname.replace(/^www\./, "") : null,
      website_status: o.website_status || (o.website ? "verified" : "unavailable"), website_source_url: o.website_source_url || null,
      hq_city: o.city, hq_country: o.country, regions_served: o.regions || [], category: o.category, size_band: o.size || "unknown", size_source_url: o.size_source || null,
      summary: o.summary, pain_hypothesis: o.pain, pain_label: o.pain_label || "HYPOTHESIS", pain_evidence_refs: o.pain_refs || [],
      service: o.service, audience: o.audience, service_why: o.why, approach_angle: o.angle, channel_suggestion: o.channel || null, outreach_draft: o.draft,
      confidence_level: o.confidence, confidence_reason: o.confidence_reason,
      score: icp[0] + need[0] + svc[0] + timing + data[0],
      score_breakdown: {
        icp: part(icp[0], 25, icp[1]), need: part(need[0], 25, need[1]), service: part(svc[0], 20, svc[1]),
        timing: part(timing, 15, { newest_fact: newest != null ? ymd(newest) : null, age_days: newest ?? null }), data_confidence: part(data[0], 15, data[1]),
      },
      score_version: "score-v1-demo",
      checks: { ok: !(o.warnings || []).length, warnings: o.warnings || [], quote_checks: Object.fromEntries(ev.map((e, i) => [String(i + 1), e.check || "match"])) },
      status: "new", status_reason: null, batch: "demo-batch", retain_until: daysAgo(-365), created_at: daysAgo(o.found), updated_at: daysAgo(o.found),
    };
    companies.push(c);
    ev.forEach((e, i) => evidence.push({
      id: id("ev"), company_id: cid, idx: i + 1, kind: e.kind, claim: e.claim, quote: e.quote, source_url: e.url, source_title: e.title,
      published_date: e.published != null ? ymd(e.published) : null, verified_on: ymd(Math.min(o.found, 3)), quote_check: e.check || "match", is_hypothesis: !!e.hypothesis,
    }));
    people.forEach((p, i) => contacts.push({
      id: id("contact"), company_id: cid, name: p.name, title: p.title, source_url: p.url, source_type: p.type, verified_on: ymd(Math.min(o.found, 4)),
      lawful_basis: "legitimate_interest_b2b", created_at: daysAgo(o.found - i * 0.001),
    }));
    activity.push({ id: id("act"), company_id: cid, actor: "system", action: "loaded", from_status: null, to_status: "new", reason: null, created_at: daysAgo(o.found) });
    let from = "new";
    for (const [to, d, reason] of moves) {
      activity.push({ id: id("act"), company_id: cid, actor: ["accepted", "rejected", "meeting_booked", "note"].includes(to) ? "sales" : "owner", action: to === "note" ? "note" : "status", from_status: to === "note" ? null : from, to_status: to === "note" ? null : to, reason: reason || null, created_at: daysAgo(d) });
      if (to !== "note") { from = to; c.status = to; c.status_reason = ["rejected", "dismissed"].includes(to) ? reason : null; c.updated_at = daysAgo(d); }
    }
  };

  lead({
    slug: "example-tours", name: "Harrow Lane Tours Ltd", website: "https://www.example.com", city: "London", country: "United Kingdom", regions: ["United Kingdom", "Europe"],
    category: "Tour operator", size: "51-200", size_source: "https://www.example.com/about", found: 1,
    summary: "A made-up tour operator for group trips in Europe. Sample data for the demo.",
    pain: "They are growing fast with a small office team, so booking changes and supplier confirmations may be slowing down.", pain_refs: [1, 2, 3],
    service: "Back-office operations", audience: "DMCs, tour operators and agencies",
    why: "They are opening a second office and hiring booking staff [1] [2], and customers say changes take a long time [3]. A back-office team can take booking changes and supplier confirmations off their desk.",
    angle: "Congratulate them on the new office, then ask how they plan to keep booking changes quick while the new team settles in.",
    channel: "Email to the operations head, found through the contact page on their website.",
    draft: "Hi Asha,\n\nCongratulations on the new Manchester office. When a team grows that fast, booking changes and supplier confirmations often pile up first.\n\nDhiti runs back-office work for tour operators: changes, confirmations and rooming lists, checked by a second person. Would a 20-minute call next week be useful?\n\nBest regards",
    confidence: "high", confidence_reason: "Three recent facts from their own site and a jobs page; the quotes were found on the pages.",
    parts: [[22, "Tour operator in the United Kingdom with 51-200 staff: the kind of company we serve."], [21, "New office and new hires, plus customers asking for faster changes."], [17, "Back-office operations fits the work they are hiring for."], 12, [10, "Two of three quotes checked on the page; one review not checked."]],
  }, [
    { kind: "expansion", claim: "Harrow Lane Tours is opening a second office in Manchester.", quote: "We are opening a second office in Manchester to handle our growing group bookings.", url: "https://www.example.com/news/second-office", title: "Harrow Lane Tours news: a second office", published: 9 },
    { kind: "hiring", claim: "They are hiring four booking coordinators.", quote: "We are hiring four booking coordinators to join the new Manchester team.", url: "https://jobs.example.com/example-tours/booking-coordinator", title: "Booking coordinator jobs", published: 6 },
    { kind: "pain", claim: "A customer review says booking changes were slow.", quote: "Changing the dates on our group booking took more than a week to confirm.", url: "https://reviews.example.org/example-tours", title: "Example reviews", published: 20, check: "not_checked" },
  ], [
    { name: "Asha Menon", title: "Head of Operations", url: "https://www.example.com/about/team", type: "company_site" },
    { name: "Daniel Hart", title: "Managing Director", url: "https://news.example.org/example-tours-expands", type: "news" },
  ], []);

  lead({
    slug: "sample-stays-hotels", name: "Saltmarsh Stays Hotels", website: "https://www.example.org", website_status: "search_result", website_source_url: "https://search.example.net/?q=sample+stays",
    city: "Goa", country: "India", regions: ["India"], category: "Hotel group", size: "201-500", found: 2,
    summary: "A made-up group of beach hotels. Sample data for the demo.",
    pain: "Month-end accounts across several new hotels may be stretching their finance team.", pain_refs: [1],
    service: "Accounts and finance support", audience: "Hotels and hospitality",
    why: "They added three hotels this year [1] and are hiring an accounts assistant [2]. Outsourced accounts support can handle reconciliations and supplier payments.",
    angle: "Ask how month-end close has changed since the new hotels opened.", channel: "Phone call to the hotel group office, from the number on their website.",
    draft: "Hi Ravi,\n\nThree new hotels in one year is a big step. Month-end usually gets harder first: more suppliers, more reconciliations.\n\nDhiti supports hotel finance teams with reconciliations and supplier payments. Could we show you how this works in 20 minutes?\n\nBest regards",
    confidence: "medium", confidence_reason: "The facts are recent, but the website came from a search result and was not opened.",
    warnings: ["Website came from a search result. It was not opened, so check it is the right company."],
    parts: [[21, "Hotel group in India with 201-500 staff."], [18, "Growth in hotels and finance hiring."], [16, "Accounts support matches the hiring."], 11, [8, "Website not opened; one quote not checked."]],
  }, [
    { kind: "expansion", claim: "Saltmarsh Stays opened three new hotels this year.", quote: "With three new properties this year, Saltmarsh Stays now runs nine hotels.", url: "https://news.example.net/sample-stays-nine-hotels", title: "Travel news (example)", published: 14 },
    { kind: "hiring", claim: "They are hiring an accounts assistant.", quote: "Accounts assistant needed for our group finance team.", url: "https://jobs.example.com/sample-stays/accounts", title: "Accounts assistant job", published: 4, check: "not_checked" },
  ], [
    { name: "Ravi Kulkarni", title: "Finance Director", url: "https://news.example.net/sample-stays-nine-hotels", type: "news" },
  ], []);

  lead({
    slug: "demo-corporate-travel", name: "Kestrel Corporate Travel Pvt Ltd", website: "https://www.example.net", city: "Mumbai", country: "India", regions: ["India", "Middle East"],
    category: "Travel management company", size: "11-50", size_source: "https://registry.example.org/demo-corporate-travel", found: 6,
    summary: "A made-up travel management company for mid-sized firms. Sample data for the demo.",
    pain: "Clients may be asking for monthly travel reports they struggle to build by hand.", pain_refs: [1],
    service: "Reporting and MIS", audience: "Corporate travel and TMCs",
    why: "They now promise monthly spend reports to clients [1]. A reporting team can build these every month from their booking data.",
    angle: "Offer a sample monthly travel report built from dummy data.", channel: "Email to the founder, through the contact form on their website.",
    draft: "Hi Maria,\n\nI saw that Kestrel Corporate Travel now offers monthly spend reports to clients. Building those by hand takes hours each month.\n\nDhiti prepares MIS reports for TMCs, checked before they go out. Shall I send a sample?\n\nBest regards",
    confidence: "medium", confidence_reason: "One clear fact from their site; size from a public filing.",
    parts: [[20, "TMC in India with 11-50 staff."], [16, "New reporting promise to clients."], [16, "Reporting and MIS fits directly."], 9, [8, "One source only."]],
  }, [
    { kind: "development", claim: "They started offering monthly spend reports to clients.", quote: "Every client now receives a monthly travel spend report.", url: "https://www.example.net/services/reporting", title: "Our services: reporting", published: 25 },
    { kind: "size", claim: "Their filing lists 34 employees.", quote: "Number of employees: 34", url: "https://registry.example.org/demo-corporate-travel", title: "Company registry (example)", published: 60 },
  ], [
    { name: "Maria Fernandes", title: "Founder and CEO", url: "https://registry.example.org/demo-corporate-travel", type: "public_filing" },
  ], [["reviewed", 2]]);

  lead({
    slug: "placeholder-ota", name: "Lumio Trips Inc", city: "Singapore", country: "Singapore", regions: ["South-East Asia"],
    category: "Online travel agency", size: "unknown", found: 9,
    summary: "A made-up online travel agency. Sample data for the demo.",
    pain: "Fast growth in bookings may mean partner and customer questions wait too long.", pain_refs: [1],
    service: "Customer and partner support", audience: "OTAs and travel technology",
    why: "They report a big jump in bookings [1]. A support team can answer customer and partner emails around the clock.",
    angle: "Ask how their support team keeps up with the new booking volume.", channel: "Introduction at a travel event, if they attend one.",
    draft: "Hello,\n\nCongratulations on the growth in bookings this year. Support queues are often the first thing to feel it.\n\nDhiti runs customer and partner support for OTAs, in your tone and your tools. Would a short call help?\n\nBest regards",
    confidence: "low", confidence_reason: "No website found, size unknown, and one quote did not match its page.",
    warnings: ["No website found.", "Size not found in a public source.", "The quote for fact [1] was not found on its page."],
    parts: [[16, "OTA in Singapore; size unknown."], [15, "Growth in bookings."], [14, "Support fits, but no direct sign."], 10, [6, "One quote did not match."]],
  }, [
    { kind: "expansion", claim: "Bookings grew sharply this year.", quote: "Bookings on our platform doubled this year.", url: "https://news.example.org/placeholder-ota-growth", title: "Tech news (example)", published: 18, check: "no_match" },
  ], [
    { name: "Tom Becker", title: "Head of Customer Experience", url: "https://events.example.com/speakers/tom-demo", type: "event" },
  ], [["reviewed", 6], ["handed_to_sales", 2]]);

  lead({
    slug: "fictional-dmc", name: "Dune Gate DMC Co", website: "https://dmc.example.com", city: "Dubai", country: "United Arab Emirates", regions: ["Middle East"],
    category: "Destination management company", size: "11-50", found: 16,
    summary: "A made-up destination management company. Sample data for the demo.",
    pain: "Supplier invoices and quality checks on group trips may be done in a hurry.", pain_refs: [1],
    service: "Quality and audit", audience: "DMCs, tour operators and agencies",
    why: "They won a large conference contract [1]. A quality team can check supplier invoices and trip files before they go out.",
    angle: "Offer a free check of one past group file.", channel: "Email to the operations manager.",
    draft: "Hi Leena,\n\nWell done on the conference contract. Big groups bring many supplier invoices, and small mistakes cost money.\n\nDhiti checks trip files and invoices before they go out. Shall we check one past file for free?\n\nBest regards",
    confidence: "medium", confidence_reason: "One recent fact from a news page.",
    parts: [[19, "DMC in the UAE with 11-50 staff."], [15, "A large new contract."], [14, "Quality checks fit big group work."], 8, [8, "One source."]],
  }, [
    { kind: "partnership", claim: "They won the contract for a large conference.", quote: "Dune Gate DMC Co will manage travel for the 2027 regional conference.", url: "https://news.example.com/fictional-dmc-conference", title: "Events news (example)", published: 30 },
  ], [
    { name: "Leena Haddad", title: "Operations Manager", url: "https://dmc.example.com/team", type: "company_site" },
  ], [["reviewed", 12], ["handed_to_sales", 9], ["accepted", 1]]);

  lead({
    slug: "test-journeys", name: "Wattle Journeys Ltd", website: "https://journeys.example.org", city: "Sydney", country: "Australia", regions: ["Australia"],
    category: "Travel agency", size: "1-10", found: 20,
    summary: "A made-up small travel agency. Sample data for the demo.",
    pain: "A very small team may be doing their own marketing and sales follow-up.", pain_refs: [],
    service: "Sales and marketing support", audience: "DMCs, tour operators and agencies",
    why: "They post about needing more enquiries [1].", angle: "Share one idea for following up on enquiries.", channel: null,
    draft: "Hi,\n\nI read your post about wanting more enquiries. Dhiti helps small agencies follow up every enquiry on time.\n\nBest regards",
    confidence: "low", confidence_reason: "Only one post, and the team is very small.",
    parts: [[12, "Agency with 1-10 staff: smaller than we usually serve."], [12, "One post about enquiries."], [12, "Sales support fits."], 6, [9, "Quote found on the page."]],
  }, [
    { kind: "pain", claim: "They say they need more enquiries.", quote: "We would love more enquiries this season.", url: "https://journeys.example.org/blog/season", title: "Wattle Journeys blog", published: 40, hypothesis: true },
  ], [], [["reviewed", 15], ["handed_to_sales", 12], ["rejected", 4, "Too small for us right now. Look again in six months."]]);

  lead({
    slug: "imaginary-hospitality", name: "Azulejo Hospitality Group", website: "https://hotels.example.net", city: "Lisbon", country: "Portugal", regions: ["Europe"],
    category: "Hotel group", size: "1000+", size_source: "https://hotels.example.net/about", found: 24,
    summary: "A made-up hotel group with city hotels. Sample data for the demo.",
    pain: "A new central bookings office may need back-office help while it is set up.", pain_label: "EVIDENCED", pain_refs: [1],
    service: "Back-office operations", audience: "Hotels and hospitality",
    why: "They are setting up a central bookings office [1] and say they want outside help [2].",
    angle: "Offer to run group booking admin while their new office is set up.", channel: "Meeting at their Lisbon office.",
    draft: "Hi Sofia,\n\nSetting up a central bookings office is a big job. Dhiti can run group booking admin while your team settles in.\n\nBest regards",
    confidence: "high", confidence_reason: "Two recent facts from their own site, both quotes found.",
    parts: [[23, "Hotel group with 1000+ staff."], [20, "They say they want outside help."], [17, "Back-office work fits directly."], 7, [11, "Both quotes found."]],
  }, [
    { kind: "development", claim: "They are setting up a central bookings office.", quote: "Our new central bookings office opens in spring.", url: "https://hotels.example.net/news/central-bookings", title: "Group news", published: 35 },
    { kind: "pain", claim: "They want outside help for booking admin.", quote: "We are looking for partners to support booking administration.", url: "https://hotels.example.net/partners", title: "Work with us", published: 33 },
  ], [
    { name: "Sofia Matos", title: "Director of Reservations", url: "https://hotels.example.net/about/leadership", type: "company_site" },
  ], [["reviewed", 20], ["handed_to_sales", 18], ["accepted", 10], ["note", 9, "First call went well. They want a short proposal."], ["meeting_booked", 3]]);

  lead({
    slug: "mock-travel-agency", name: "Maplewood Travel Agency", website: "https://mock.example.com", city: "Toronto", country: "Canada", regions: ["Canada"],
    category: "Travel agency", size: "1-10", found: 8,
    summary: "A made-up agency. Sample data for the demo.",
    pain: "They may need help with reports.", pain_refs: [],
    service: "Reporting and MIS", audience: "Corporate travel and TMCs",
    why: "Their site mentions reports [1].", angle: "None yet.", channel: null,
    draft: "Hello,\n\nDhiti prepares reports for travel companies.\n\nBest regards",
    confidence: "low", confidence_reason: "Weak signal from one page.",
    parts: [[8, "Very small agency."], [8, "Weak signal."], [10, "Reporting might fit."], 5, [7, "One quote."]],
  }, [
    { kind: "other", claim: "Their site mentions reports.", quote: "Reports available on request.", url: "https://mock.example.com/services", title: "Services", published: 70 },
  ], [], [["dismissed", 1, "Not a travel company after all: they sell insurance."]]);

  return { companies, contacts, evidence, activity };
}

/* ---------- Website (v6.5, v6.12). A made-up site on example.com with made-up numbers: Search Console, Google
   Analytics, PageSpeed, the site check and uptime "connected" (one PageSpeed error). With { ga4: false } Google
   Analytics is "not connected", so the UNAVAILABLE path shows (demo ?site=ga4off). The weekly reports, the 7-day
   breakdowns (country, channel, landing page) and the demo live panel are added up from the same made-up daily rows,
   so the numbers agree with each other. ---------- */
export const DEMO_COUNTRIES = [["India", 0.46], ["United States", 0.17], ["United Kingdom", 0.11], ["United Arab Emirates", 0.08], ["Australia", 0.06], ["Canada", 0.05], ["Singapore", 0.04], ["Germany", 0.03]];
export const DEMO_CHANNELS = [["Organic Search", 0.44], ["Direct", 0.27], ["Referral", 0.11], ["Organic Social", 0.1], ["Email", 0.05], ["Unassigned", 0.03]];
/** Splits a whole number by shares so the parts add up to it exactly (largest remainder). [[name, share]] -> [[name, n]]. */
export function splitWhole(total, shares) {
  const sum = shares.reduce((t, [, w]) => t + w, 0) || 1;
  const raw = shares.map(([k, w]) => [k, (total * w) / sum]);
  const out = raw.map(([k, v]) => [k, Math.floor(v)]);
  let left = total - out.reduce((t, [, v]) => t + v, 0);
  const order = raw.map(([, v], i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]);
  for (let j = 0; left > 0 && j < order.length; j++, left--) out[order[j][1]][1] += 1;
  return out;
}
export function buildSite({ ga4: ga4On = true } = {}) {
  const DAY = 86400000;
  const SITE = "https://www.example.com";
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const ymd = (d) => new Date(Date.now() + 330 * 60000 - d * DAY).toISOString().slice(0, 10);
  const daysAgo = (d, h = 0) => new Date(Date.now() - d * DAY - h * 3600e3).toISOString();
  const metrics = [];
  const put = (day, source, metric, value, dimension = "") => metrics.push({ day, source, metric, dimension, value, kind: "measured" });
  const FIRST = 45; // the first made-up run was 45 days ago
  // GA4 has its own seed, so the other made-up numbers stay the same with or without it.
  let seed4 = 11;
  const rnd4 = () => { seed4 = (seed4 * 16807) % 2147483647; return (seed4 - 1) / 2147483646; };
  for (let d = FIRST; d >= 0; d--) {
    const day = ymd(d);
    const growth = (FIRST - d) / FIRST;
    if (ga4On && d >= 1) { // GA4 daily numbers end yesterday, like the collector
      const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
      const sessions = Math.round((36 + growth * 30) * (dow === 0 || dow === 6 ? 0.68 : 1) + rnd4() * 12);
      put(day, "ga4", "sessions", sessions);
      put(day, "ga4", "total_users", Math.round(sessions * (0.8 + rnd4() * 0.06)));
      put(day, "ga4", "engaged_sessions", Math.round(sessions * (0.54 + rnd4() * 0.1)));
      put(day, "ga4", "key_events", Math.floor(sessions * 0.035 + rnd4() * 1.6));
    }
    if (d >= 3) { // Search Console data arrives about 3 days late
      const impressions = Math.round(260 + growth * 180 + rnd() * 90);
      const clicks = Math.round(impressions * (0.028 + rnd() * 0.02));
      put(day, "gsc", "impressions", impressions);
      put(day, "gsc", "clicks", clicks);
      put(day, "gsc", "ctr", Math.round((clicks / impressions) * 10000) / 10000);
      put(day, "gsc", "position", Math.round((24 - growth * 6 + rnd() * 3) * 10) / 10);
    }
    for (const [dim, base] of [["mobile:/", 58], ["mobile:/blog/", 64], ["desktop:/", 88]]) {
      put(day, "psi", "performance", Math.min(100, Math.round(base + growth * 6 + rnd() * 6)), dim);
      put(day, "psi", "accessibility", Math.round(91 + rnd() * 4), dim);
      put(day, "psi", "best_practices", Math.round(95 + rnd() * 4), dim);
      put(day, "psi", "seo", Math.round(90 + rnd() * 8), dim);
    }
    // Uptime is checked once a day on four key pages (dimension = the path), like the collector.
    for (const path of ["/", "/services/", "/contact/", "/blog/"]) {
      const up = d === 17 && path === "/blog/" ? 0 : 1;
      put(day, "uptime", "up", up, path);
      if (up) put(day, "uptime", "response_ms", Math.round(320 + rnd() * 260), path);
    }
    put(day, "crawl", "pages_checked", 28);
    put(day, "crawl", "pages_ok", d > 8 ? 26 : 27);
  }
  // GA4 7-day breakdowns for the 7 days to yesterday (day = yesterday), like collectGa4.
  if (ga4On) {
    const end = ymd(1);
    const week = metrics.filter((m) => m.source === "ga4" && m.dimension === "" && m.day > ymd(8) && m.day <= end);
    const total = (m) => week.filter((r) => r.metric === m).reduce((t, r) => t + r.value, 0);
    const sessions7 = total("sessions"), engaged7 = total("engaged_sessions"), key7 = total("key_events");
    for (const [name, n] of splitWhole(sessions7, DEMO_COUNTRIES)) if (n) put(end, "ga4", "country_sessions_7d", n, name);
    for (const [name, n] of splitWhole(sessions7, DEMO_CHANNELS)) if (n) put(end, "ga4", "channel_sessions_7d", n, name);
    // Landing pages: the top 8 of the made-up site (the rest are small pages not listed).
    const pages = [["/", 0.34, 0.25], ["/blog/sample-guide/", 0.19, 0.05], ["/services/sample-service/", 0.12, 0.15], ["/services/", 0.09, 0.05], ["/blog/sample-post/", 0.08, 0], ["/contact/", 0.06, 0.5], ["/about/", 0.05, 0], ["/blog/another-sample/", 0.04, 0]];
    const listed = Math.round(sessions7 * 0.97);
    const bySessions = splitWhole(listed, pages.map(([p, w]) => [p, w]));
    const byKey = splitWhole(key7, pages.map(([p, , k]) => [p, k]));
    const rate = engaged7 / Math.max(1, sessions7);
    bySessions.forEach(([page, n], i) => {
      put(end, "ga4", "landing_sessions_7d", n, page);
      put(end, "ga4", "landing_engaged_sessions_7d", Math.min(n, Math.round(n * (rate + (i % 3 === 0 ? 0.08 : -0.05)))), page);
      put(end, "ga4", "landing_key_events_7d", Math.min(n, byKey[i][1]), page);
    });
  }
  const sources = (o = {}) => ({
    gsc: { status: "ok", detail: "Its numbers arrive about 3 days late." },
    ga4: ga4On ? { status: "ok", detail: "45 days with data up to yesterday; landing pages, countries and channels for the last 7 days." } : { status: "not_connected", detail: "No read-only access yet." },
    psi: { status: "ok", detail: "3 pages checked on phone and computer." },
    crawl: { status: "ok", detail: "28 pages checked." },
    uptime: { status: "ok", detail: "Answered in 412 ms." },
    ...o,
  });
  const runs = Array.from({ length: 10 }, (_, i) => {
    const started = daysAgo(i, 5);
    return {
      id: `siterun-${String(i + 1).padStart(2, "0")}-demo`, started_at: started, finished_at: new Date(new Date(started).getTime() + 94e3).toISOString(),
      ok: true, trigger: "schedule", pages_checked: 28, notes: null,
      sources: sources(i === 6 ? { psi: { status: "error", detail: "PageSpeed did not answer in time. It tries again tomorrow." } } : {}),
    };
  });

  // Reports for the last two full weeks (Monday to Sunday), built on the Monday after each week, in the collector's
  // shape (marketing/engine/src/site/report.js), from the same made-up rows.
  const thisMon = weekStartIST();
  const inRange = (m, a, b) => m.day >= a && m.day <= b;
  const rows = (a, b, source, metric, dim = "") => metrics.filter((m) => m.source === source && m.metric === metric && inRange(m, a, b) && (dim === "*" || m.dimension === dim));
  const sum = (xs) => xs.reduce((t, r) => t + r.value, 0);
  const avg = (xs) => (xs.length ? sum(xs) / xs.length : null);
  const pct = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);
  const item = (key, label, source, unit, cur, prev, period, prevPeriod) => (prev == null
    ? { key, label, source, unit, status: "MEASURED", value: cur, period, change: null, change_note: "UNAVAILABLE: no measured previous week to compare" }
    : { key, label, source, unit, status: "MEASURED", value: cur, period, previous: prev, previous_period: prevPeriod, change: Math.round((cur - prev) * 100) / 100, change_pct: pct(cur, prev) });
  const off = (key, label, source, unit, reason) => ({ key, label, source, unit, status: "UNAVAILABLE", value: null, reason: `UNAVAILABLE: ${reason}` });
  const report = (ws, { first = false, ...extra } = {}) => {
    const we = addDays(ws, 6);
    const today = addDays(ws, 7); // built on the Monday after the week
    // Search Console lags: its week is the latest 7 days with data (ending 3 days before the build).
    const gEnd = addDays(today, -3), gStart = addDays(gEnd, -6), pEnd = addDays(gStart, -1), pStart = addDays(pEnd, -6);
    const gsc = (a, b) => {
      const clicks = sum(rows(a, b, "gsc", "clicks")), impressions = sum(rows(a, b, "gsc", "impressions"));
      return { clicks, impressions, ctr: Math.round((clicks / Math.max(1, impressions)) * 1000) / 10, position: Math.round(avg(rows(a, b, "gsc", "position")) * 10) / 10 };
    };
    const g = gsc(gStart, gEnd), gp = gsc(pStart, pEnd);
    const gPer = { start: gStart, end: gEnd }, gPrev = { start: pStart, end: pEnd };
    const psiDay = (dim, m) => rows(today, today, "psi", m, dim)[0]?.value ?? null;
    const psiStrategy = (prefix) => {
      const dims = [...new Set(metrics.filter((m) => m.source === "psi" && m.day === today && m.dimension.startsWith(prefix)).map((m) => m.dimension))];
      const mean = (m) => Math.round(avg(dims.map((d) => ({ value: psiDay(d, m) }))));
      return { pages: dims.length, basis: `average of ${dims.length} page(s) tested`, performance: mean("performance"), accessibility: mean("accessibility"), best_practices: mean("best_practices"), seo: mean("seo"), lcp_ms: 2400 + dims.length * 300, cls: 0.04 };
    };
    const ups = rows(ws, we, "uptime", "up", "*");
    const homeMs = rows(today, today, "uptime", "response_ms", "/")[0]?.value ?? null;
    const ga = "No read-only access yet.";
    // GA4: the Monday to Sunday week and the week before. Users are de-duplicated over a week by GA4, so the weekly
    // number is less than the sum of the daily ones (made up here as 88% of the sum).
    const gaWeek = (a, b) => {
      const t = (m) => sum(rows(a, b, "ga4", m));
      return { sessions: t("sessions"), users: Math.round(t("total_users") * 0.88), engaged: t("engaged_sessions"), key_events: t("key_events") };
    };
    const aw = gaWeek(ws, we), ap = gaWeek(addDays(ws, -7), addDays(ws, -1));
    const aPer = { start: ws, end: we }, aPrev = { start: addDays(ws, -7), end: addDays(ws, -1) };
    return {
      version: 1, generated_at: `${today}T01:10:00.000Z`, week_start: ws, week_end: we,
      headline: [
        item("gsc_clicks", "Search clicks", "gsc", "count", g.clicks, gp.clicks, gPer, gPrev),
        item("gsc_impressions", "Search impressions", "gsc", "count", g.impressions, gp.impressions, gPer, gPrev),
        item("gsc_ctr", "Search click-through rate", "gsc", "percent", g.ctr, gp.ctr, gPer, gPrev),
        item("gsc_position", "Average Search position", "gsc", "position", g.position, gp.position, gPer, gPrev),
        ...(ga4On ? [
          item("ga4_sessions", "Website visits (sessions)", "ga4", "count", aw.sessions, ap.sessions, aPer, aPrev),
          item("ga4_users", "Visitors (users)", "ga4", "count", aw.users, ap.users, aPer, aPrev),
          item("ga4_engaged_sessions", "Engaged visits", "ga4", "count", aw.engaged, ap.engaged, aPer, aPrev),
          item("ga4_key_events", "Key events (enquiries and other goals)", "ga4", "count", aw.key_events, ap.key_events, aPer, aPrev),
        ] : [
          off("ga4_sessions", "Website visits (sessions)", "ga4", "count", ga),
          off("ga4_users", "Visitors (users)", "ga4", "count", ga),
          off("ga4_engaged_sessions", "Engaged visits", "ga4", "count", ga),
          off("ga4_key_events", "Key events (enquiries and other goals)", "ga4", "count", ga),
        ]),
        { key: "uptime_home", label: "Home page up at check time", source: "uptime", unit: "boolean", status: "MEASURED", value: 1, period: { start: today, end: today } },
        { key: "home_response_ms", label: "Home page response time", source: "uptime", unit: "ms", status: "MEASURED", value: homeMs, period: { start: today, end: today } },
        { key: "uptime_pct", label: "Uptime (daily checks of key pages)", source: "uptime", unit: "percent", status: "MEASURED", value: Math.round((sum(ups) / Math.max(1, ups.length)) * 1000) / 10, checks: ups.length, days: 7, period: { start: ws, end: we } },
        { key: "pages_ok", label: "Pages that loaded correctly", source: "crawl", unit: "count", status: "MEASURED", value: rows(today, today, "crawl", "pages_ok")[0]?.value ?? null, of: 28, period: { start: today, end: today } },
        first
          ? item("psi_mobile_performance", "Home page mobile performance score", "psi", "score", psiDay("mobile:/", "performance"), null, { start: today, end: today })
          : item("psi_mobile_performance", "Home page mobile performance score", "psi", "score", psiDay("mobile:/", "performance"), psiDay("mobile:/", "performance") - 3, { start: today, end: today }, null),
      ],
      psi: { status: "MEASURED", by_page: [], mobile: psiStrategy("mobile:"), desktop: psiStrategy("desktop:") },
      search: {
        status: "MEASURED", period: gPer,
        top_pages: [
          { page: `${SITE}/blog/sample-guide/`, clicks: Math.round(g.clicks * 0.34), impressions: Math.round(g.impressions * 0.22), ctr_pct: 3.9, position: 11.2 },
          { page: `${SITE}/`, clicks: Math.round(g.clicks * 0.25), impressions: Math.round(g.impressions * 0.18), ctr_pct: 3.4, position: 8.7 },
          { page: `${SITE}/services/sample-service/`, clicks: Math.round(g.clicks * 0.12), impressions: Math.round(g.impressions * 0.15), ctr_pct: 2.1, position: 19.4 },
        ],
        top_queries: [
          { query: "sample company name", clicks: Math.round(g.clicks * 0.2), impressions: Math.round(g.impressions * 0.05), ctr_pct: 18.2, position: 1.3 },
          { query: "example back office help", clicks: Math.round(g.clicks * 0.08), impressions: Math.round(g.impressions * 0.12), ctr_pct: 1.6, position: 14.8 },
        ],
      },
      sources: sources(),
      cannot_measure: [
        ...(ga4On ? [] : [`Google Analytics (GA4): not connected (${ga})`, "Visits, visitors and enquiries from the website (needs GA4)."]),
        "LinkedIn page and post analytics (no LinkedIn connection in this report).",
        "Backlinks and competitor rankings (no free, reliable source; never estimated).",
      ],
      thresholds: { clicks_pct: 20, psi_points: 10 },
      ...extra,
    };
  };
  const lastMon = addDays(thisMon, -7);
  const reports = [
    { id: "sitereport-02-demo", week_start: lastMon, run_id: runs[0]?.id, created_at: `${thisMon}T01:10:00.000Z`, data: report(lastMon, {
      summary: "Sample report (made up): search clicks went up, and two new high issues are open: a sitemap page that doesn't open and a wrong main address.",
      nothing_material: false, material: ["Search clicks rose", "2 new high-severity website issues"],
      issues: { status: "MEASURED", open: 6, high: 2, medium: 2, low: 2, by_severity: { high: 2, medium: 2, low: 2 }, new: 2, fixed: 1, compared_with: addDays(lastMon, -7) },
      top_issues: [
        { check_key: "sitemap_url_not_200", url: `${SITE}/blog/removed-sample/`, severity: "high", detail: "Listed in the sitemap, returns 404.", what_to_do: "Fix the page, or remove its address from the sitemap if the page is gone.", new: true },
        { check_key: "canonical_mismatch", url: `${SITE}/services/sample-service/`, severity: "high", detail: "Canonical points to /services/.", what_to_do: "Point the canonical link at the page's own address.", new: true },
        { check_key: "broken_internal_link", url: `${SITE}/blog/sample-post/`, severity: "medium", detail: "Links to /services/old-sample-page/ (404).", what_to_do: "Fix or remove links that lead to missing pages.", new: false },
      ],
    }) },
    { id: "sitereport-01-demo", week_start: addDays(lastMon, -7), run_id: runs[7]?.id, created_at: `${lastMon}T01:10:00.000Z`, data: report(addDays(lastMon, -7), {
      first: true, summary: "nothing material", nothing_material: true, material: [],
      issues: { status: "MEASURED", open: 5, high: 0, medium: 3, low: 2, by_severity: { high: 0, medium: 3, low: 2 }, new: null, fixed: null },
      top_issues: [],
    }) },
  ];

  const I = (o) => ({ id: `siteissue-${o.n}-demo`, owner_note: null, resolved_at: null, fix_pr_url: null, last_seen: daysAgo(0, 5), ...o });
  // Check keys are the collector's (crawl.js CHECKS); 06 is a made-up key, to show the fallback title.
  const issues = [
    I({ n: "01", check_key: "sitemap_url_not_200", url: `${SITE}/blog/removed-sample/`, severity: "high", status: "open", detail: "Listed in the sitemap, returns 404.", first_seen: daysAgo(4) }),
    I({ n: "02", check_key: "canonical_mismatch", url: `${SITE}/services/sample-service/`, severity: "high", status: "open", detail: "Canonical points to /services/.", first_seen: daysAgo(4) }),
    I({ n: "03", check_key: "meta_description_missing", url: `${SITE}/blog/another-sample/`, severity: "medium", status: "open", detail: "No meta description on the page.", first_seen: daysAgo(12) }),
    I({ n: "04", check_key: "broken_internal_link", url: `${SITE}/blog/sample-post/`, severity: "medium", status: "open", detail: "Links to /services/old-sample-page/ (404).", first_seen: daysAgo(20) }),
    I({ n: "05", check_key: "img_missing_alt", url: `${SITE}/about/`, severity: "low", status: "open", detail: "2 pictures have no alt text.", first_seen: daysAgo(20) }),
    I({ n: "06", check_key: "sample_made_up_check", url: `${SITE}/`, severity: "low", status: "open", detail: "A made-up check the page has no words for yet (shows the fallback title).", first_seen: daysAgo(3) }),
    I({ n: "07", check_key: "canonical_missing", url: `${SITE}/blog/sample-guide/`, severity: "medium", status: "fix_requested", detail: "No canonical link.", first_seen: daysAgo(15), owner_note: "Please fix it with the next blog.", fix_pr_url: "https://github.com/example/example-site/pull/12" }),
    I({ n: "08", check_key: "og_image_missing", url: `${SITE}/contact/`, severity: "low", status: "fix_requested", detail: "No og:image on the page.", first_seen: daysAgo(15) }),
    I({ n: "09", check_key: "title_length", url: `${SITE}/careers/`, severity: "low", status: "ignored", detail: "Title is 74 characters.", first_seen: daysAgo(30), owner_note: "A sample page we are about to remove." }),
    I({ n: "10", check_key: "broken_internal_link", url: `${SITE}/blog/old-sample/`, severity: "medium", status: "fixed", detail: "Linked to a sample page that was moved.", first_seen: daysAgo(25), last_seen: daysAgo(3), resolved_at: daysAgo(2) }),
  ];
  return { runs, metrics, issues, reports };
}

/** The storage clean-up log (storage_purges), made up. */
function buildPurges() {
  const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString();
  return [
    { id: "purge-03-demo", created_at: daysAgo(2), actor: "owner", reason: "owner_remove_media", bytes: 21_402_118, content_item_id: null },
    { id: "purge-02-demo", created_at: daysAgo(9), actor: "sweep", reason: "superseded_version", bytes: 8_811_402, content_item_id: null },
    { id: "purge-01-demo", created_at: daysAgo(16), actor: "one_time", reason: "one_time", bytes: 96_210_554, content_item_id: null },
  ];
}

export function buildFixtures() {
  n = 0;
  const thisMon = weekStartIST();
  const nextMon = addDays(thisMon, 7);
  const lastMon = addDays(thisMon, -7);
  const runW = { id: id("run"), kind: "weekly", status: "succeeded", started_at: ago(60 * 26), finished_at: ago(60 * 26 - 47), usage: { blogs: 3, carousels: 3, graphics: 6, videos: 3 }, error: null };
  const runs = [
    { id: id("run"), kind: "publish", status: "succeeded", started_at: ago(22), finished_at: ago(21), usage: {}, error: null },
    { id: id("run"), kind: "jobs", status: "succeeded", started_at: ago(60 * 5), finished_at: ago(60 * 5 - 9), usage: { revisions: 2 }, error: null },
    { id: id("run"), kind: "publish", status: "failed", started_at: ago(60 * 9), finished_at: ago(60 * 9 - 1), usage: {}, error: "git push rejected: remote has new commits (retried on next run)" },
    runW,
    { id: id("run"), kind: "weekly", status: "succeeded", started_at: ago(60 * 24 * 8), finished_at: ago(60 * 24 * 8 - 52), usage: {}, error: null },
  ];
  const logs = {
    [runW.id]: [
      "08:00:02 run start kind=weekly",
      "08:00:05 context: 14 existing posts, next order 15, 3 revisions pending",
      "08:03:41 research: 23 sources read, 6 trends, 5 pain points",
      "08:05:12 topics: 3 planned (Mon, Wed, Fri)",
      "08:19:30 blog 1 saved (1,412 words, checks passed)",
      "08:22:04 cover: magnific stock #2148 'travel agency office' 6000x4000",
      "08:31:10 carousel 1 rendered (7 slides + PDF)",
      "08:44:58 reel 1 rendered silent preview, awaiting voiceover",
      "08:47:03 run finish status=succeeded",
    ].join("\n"),
  };

  const brief = {
    id: id("brief"), run_id: runW.id, week_start: nextMon, created_at: ago(60 * 25),
    summary:
      "Airline debit memos are back in the news as carriers tighten fare audits after the festive peak. Group travel for weddings and MICE is up sharply for December to February, and hotels are pushing earlier rooming-list cut-offs. Agencies are openly discussing support costs as margins compress.",
    trends: [
      { title: "Carriers tighten post-ticketing fare audits", detail: "Several carriers announced stricter ADM policies for reissues and fare basis mismatches from January.", source_urls: ["https://www.iata.org/en/services/finance/bsp/"] },
      { title: "Wedding and MICE groups drive winter demand", detail: "Group bookings for Rajasthan and Goa are pacing well ahead of last year.", source_urls: ["https://www.tourism.gov.in/"] },
      { title: "Hotels move rooming-list cut-offs earlier", detail: "Large properties now ask for final names 72 hours out instead of 48.", source_urls: [] },
    ],
    pain_points: [
      { audience: "Agency owners", pain: "ADMs eat margin and arrive weeks after the mistake", evidence: "Owners in travel-trade forums report 0.5-1% of ticket value lost to ADMs.", source_urls: ["https://www.iata.org/"] },
      { audience: "Group desks", pain: "Last-minute rooming list changes and mismatches at check-in", evidence: "Recurring complaints in hotel group-sales communities.", source_urls: [] },
      { audience: "Support heads", pain: "Repeat contacts on refunds", evidence: "Refund status is the top contact reason across OTAs.", source_urls: [] },
    ],
    competitor_notes: [
      { competitor: "Large BPO A", url: "https://example.com", observation: "Generic 'travel BPO' messaging, no specifics on ADM prevention." },
      { competitor: "Mid-tier back office B", url: "https://example.com", observation: "Publishes weekly but thin content, under 600 words, no sources." },
    ],
    opportunities: [
      { idea: "Own the 'second-check desk' idea for ADM prevention", why_now: "Carrier audits are tightening in January.", source_urls: ["https://www.iata.org/en/services/finance/bsp/"] },
      { idea: "A practical rooming-list checklist for winter groups", why_now: "Peak group season starts in two weeks.", source_urls: [] },
      { idea: "Support quality without cost blow-outs", why_now: "Margins are compressing after the festive peak.", source_urls: [] },
    ],
    sources: [
      { title: "IATA Billing and Settlement Plan", url: "https://www.iata.org/en/services/finance/bsp/" },
      { title: "Ministry of Tourism statistics", url: "https://www.tourism.gov.in/" },
      { title: "Travel trade forum thread on ADMs", url: "https://example.com/forum/adm" },
    ],
  };
  const oldBrief = { ...brief, id: id("brief"), week_start: thisMon, created_at: ago(60 * 24 * 8), summary: "Shoulder-season planning, corporate travel policy refreshes and hotel rate loading dominated the week.", trends: brief.trends.slice(0, 2), opportunities: brief.opportunities.slice(0, 2) };

  const T = (o) => ({ id: id("topic"), brief_id: brief.id, week_start: nextMon, angle: "", secondary_keywords: [], audience: "Travel agency owners", rationale: "", priority: 1, status: "ready", error: null, created_at: ago(60 * 25), ...o });
  const tA = T({ title: "A second-check desk for airline ADMs", primary_keyword: "airline ADM prevention", category: "Travel operations", planned_publish_date: nextMon, priority: 1, rationale: "Carrier audits tighten in January; owners are actively searching for ADM fixes.", angle: "Calm daily process beats heroic month-end clean-ups." });
  const tB = T({ title: "Group rooming lists: the 48-hour checklist", primary_keyword: "group rooming list checklist", category: "Hotel operations", planned_publish_date: addDays(nextMon, 2), priority: 2, status: "producing" });
  const tC = T({ title: "Support quality without the cost blow-out", primary_keyword: "travel customer support outsourcing", category: "Customer support", planned_publish_date: addDays(nextMon, 4), priority: 3, status: "planned" });
  const L = (o) => T({ brief_id: oldBrief.id, week_start: thisMon, status: "ready", ...o });
  const tL1 = L({ title: "Corporate hotel rate loading without the errors", primary_keyword: "corporate hotel rate loading", category: "Hotel operations", planned_publish_date: thisMon });
  const tL2 = L({ title: "What a good travel reporting pack looks like", primary_keyword: "corporate travel reporting", category: "Travel operations", planned_publish_date: addDays(thisMon, 2) });
  const tL3 = L({ title: "Training a first-time operations hire in 30 days", primary_keyword: "operations training", category: "People & careers", planned_publish_date: addDays(thisMon, 4) });
  const topics = [tA, tB, tC, tL1, tL2, tL3];

  const items = [];
  const assets = [];
  const asset = (item, kind, storage_path, extra = {}) => assets.push({ id: id("asset"), content_item_id: item.id, kind, storage_path, mime: extra.mime || "image/png", width: extra.width ?? null, height: extra.height ?? null, position: extra.position ?? 0, meta: extra.meta || { stock: [{ provider: "magnific", id: "2148", title: "Agency office" }] }, created_at: item.created_at });

  const blog = (topic, o) => {
    const it = {
      id: id("item"), topic_id: topic.id, parent_id: null, type: "blog", version: 1, feedback: null, approved_at: null, approved_by: null,
      published_at: null, published_url: null, error: null, created_at: ago(60 * 24), updated_at: ago(60 * 2), scheduled_for: at(topic.planned_publish_date), ...o,
    };
    it.title = it.body.frontmatter.title;
    items.push(it);
    asset(it, "blog_cover", `demo/${o.cover}`, { mime: "image/webp", width: 1600, height: 900, meta: { stock: [{ provider: "magnific", id: "71829", title: o.cover.replace(".jpg", "") + " stock photo" }] } });
    return it;
  };
  const blogBody = (topic, { slug, description, md, image, claims, keywords = [], sources = [], faq = [], market, topicCheck }) => ({
    slug,
    frontmatter: { title: topic.title, description, category: topic.category, image: `${slug}.webp`, imageAlt: "Operations team at work", order: 15, date: topic.planned_publish_date },
    markdown: md,
    word_count: countWords(md),
    meta: { primary_keyword: topic.primary_keyword, secondary_keywords: keywords, faq, ...(market ? { market } : {}) },
    // Duplicate-topic check (engine save-blog, search-insights.js topicCheck); demo posts only.
    ...(topicCheck ? { topic_check: { checked_at: "2026-11-23T09:12:00Z", ...topicCheck } } : {}),
    sources,
    checks: { passed: true, messages: [] },
    cover_stock: { id: "71829", title: image },
    ...(claims ? { claims } : {}),
  });

  const bA = blog(tA, { status: "pending_review", cover: "office.jpg", body: blogBody(tA, { slug: "second-check-desk-airline-adm", description: "A small second-check desk reviews every ticket on the day it is issued, while it can still be voided. Here is how to set one up in two weeks.", md: ADM_MD, image: "office", claims: ADM_CLAIMS,
    keywords: ["debit memo", "BSP", "ticketing audit"],
    sources: [{ title: "Sample: IATA, Billing and Settlement Plan", url: BSP }, { title: "Sample: IATA, ADM policy guidance", url: ADMP }],
    faq: [{ q: "What is an ADM?", a: "An agency debit memo is a charge an airline raises against an agency after a sale is reported in BSP." }],
    market: "international", topicCheck: { status: "clear", checks: [{ phrase: tA.primary_keyword, status: "none", by: null }, { phrase: tA.title, status: "none", by: null }] } }) });
  // The 10/10 standard (engine src/standard.js): the fresh reviewer's scores, shown in "Before you approve".
  bA.body.review = { round: 2, target_market: "Ticketing and finance teams at UK and UAE agencies", missed_insight: "Most ADM guides explain disputes, but the cheapest fix is a same-day second check while the ticket can still be voided.",
    scores: [["Topic", 10, "Weekly cost for every BSP agency; fits back-office operations; no post on it yet."], ["Opening", 9, "Starts at the ticketing desk at 17:40 with 3 tickets; the bold line lands by word 90."], ["Insight", 10, "The void window as the real control is missing from all top 5 results."], ["Practical value", 10, "Seven numbered checks, a log with exact fields, an owner and a daily routine."], ["Evidence", 9, "IATA pages for every rule; one vendor source, named in the sentence."], ["Voice", 10, "Reads like a ticketing lead; no reused headings or closing line."], ["Structure and length", 9, "1,420 words, 8 sections, one table and one callout; method before background."], ["SEO", 10, "Keyword in title, first 100 words and an H2; 52-word snippet; 3 internal links."], ["Visuals and lead magnet", 9, "Cover shows a real ticketing desk; the check log PDF matches the method."], ["Business result", 10, "The CTA names back-office operations and follows from the void window."]].map(([name, score, reason]) => ({ name, score, reason })) };
  bA.body.cover_options = [
    { id: "430105778", title: "Business people reviewing data on laptop in office", url_preview: "https://img.magnific.com/premium-photo/business-people-reviewing-data-laptop-office_925414-20831.jpg", chosen: true, width: 6000, height: 4000 },
    { id: "429687442", title: "Colleagues collaborating on data analysis in corporate office", url_preview: "https://img.magnific.com/premium-photo/colleagues-collaborating-data-analysis-corporate-office_971166-171464.jpg", width: 5472, height: 3648 },
    { id: "28637615", title: "Business team discussing financial document", url_preview: "https://img.magnific.com/premium-photo/business-team-discussing-financial-document_252847-36395.jpg", width: 5760, height: 3840 },
  ];
  const bB = blog(tB, { status: "approved", approved_at: ago(180), approved_by: "demo-owner@example.com", cover: "manager.jpg", body: blogBody(tB, { slug: "group-rooming-list-checklist", description: "The 48-hour rooming list checklist our group desk uses to stop check-in surprises for wedding and MICE groups.", md: ROOMING_MD, image: "manager", claims: ROOMING_CLAIMS,
    keywords: ["rooming list", "group booking", "hotel check-in"],
    sources: [{ title: "Sample: hotel group booking guide", url: "https://www.ahla.com/" }] }) });
  const bC = blog(tC, { status: "changes_requested", feedback: "Open with a real scenario from an OTA, and cite one external source on repeat contacts.", cover: "phone.jpg", body: blogBody(tC, { slug: "support-quality-without-cost", description: "Support quality is a process problem before it is a people problem. How rural teams keep quality high and costs steady.", md: SUPPORT_MD, image: "phone", claims: SUPPORT_CLAIMS,
    keywords: ["repeat contacts", "first-contact resolution", "support outsourcing"],
    sources: [{ title: "Sample: customer service research summary", url: "https://www.gartner.com/en/customer-service-support" }, { title: "Travel trade forum thread", url: "https://example.com/forum/support" }],
    topicCheck: { status: "close", checks: [{ phrase: tC.primary_keyword, status: "close", by: { kind: "live post", ref: "demo-support", slug: "demo-support", title: "Sample: outsourced travel support, what to check", shared: ["travel", "support"] } }] } }) });
  const pub = (topic, slug, cover, daysAgo, md) => {
    const it = blog(topic, { status: "published", cover, created_at: ago(60 * 24 * (daysAgo + 3)), updated_at: ago(60 * 24 * daysAgo), approved_at: ago(60 * 24 * (daysAgo + 1)), approved_by: "demo-owner@example.com", published_at: ago(60 * 24 * daysAgo), published_url: `https://www.dhitiservices.com/blog/${slug}/`, scheduled_for: ago(60 * 24 * daysAgo), body: blogBody(topic, { slug, description: "Published last week.", md, image: cover }) });
    return it;
  };
  const pL1 = pub(tL1, "corporate-hotel-rate-loading", "manager.jpg", 5, "Load corporate hotel rates the day the contract lands, not the day before the first booking.\n\n## Why rates go wrong\n\nA rate loaded in a hurry is a rate loaded wrong. Give one person the job, and check every loaded rate against the contract before the first booking.");
  const pL2 = pub(tL2, "corporate-travel-reporting", "office.jpg", 3, "A reporting pack that arrives on the same day every month earns more trust than a prettier one that arrives late.\n\n## What goes in it\n\nSpend by traveller, by route and by supplier, the bookings outside policy, and the savings against the agreed rates.");
  const pL3 = pub(tL3, "first-operations-job-training", "phone.jpg", 9, "A first operations hire learns fastest from real cases with a patient colleague, not from a manual.\n\n## The first 30 days\n\nWeek one: shadow. Week two: do the work while someone checks it. Weeks three and four: do it alone, with a daily review.");

  const derived = (parent, type, o) => {
    const it = { id: id("item"), topic_id: parent.topic_id, parent_id: parent.id, type, version: 1, feedback: null, approved_at: null, approved_by: null, published_at: null, published_url: null, error: null, scheduled_for: null, created_at: ago(60 * 23), updated_at: ago(60 * 2), ...o };
    items.push(it);
    return it;
  };

  const carouselFor = (parent, topic, status, extra = {}, c = CAROUSELS.adm) => {
    const slides = [{ kind: "cover", eyebrow: topic.category, headline: topic.title, body: "" }, ...c.slides,
      { kind: "cta", eyebrow: "Dhiti Services", headline: "Read the full guide on our blog", body: "dhitiservices.com/blog" }];
    const it = derived(parent, "carousel", {
      status, title: `${topic.title} · carousel`, ...extra,
      body: { caption_linkedin: `${topic.title}.\n\n${c.linkedin}`, caption_instagram: `${topic.title}. ${c.instagram}`, hashtags: c.hashtags, slides },
    });
    slides.forEach((s, i) => asset(it, "carousel_slide", slideSvg({ ...s, index: i + 1, total: slides.length, dark: i === 0 || s.kind === "quote" || s.kind === "cta" }), { position: i, width: 1080, height: 1350, meta: { stock: [] } }));
    asset(it, "carousel_pdf", "demo/carousel.pdf", { mime: "application/pdf", position: 99, meta: {} });
    return it;
  };
  const graphicFor = (parent, topic, status, g, extra = {}) => {
    const it = derived(parent, "graphic", { status, title: `${topic.title} · ${g.kind}`, ...extra, body: { ...g, caption: [g.headline, g.body].filter(Boolean).map((t) => (/[.!?]$/.test(t) ? t : `${t}.`)).join(" "), hashtags: ["TravelOps", "Dhiti"] } });
    asset(it, "graphic", slideSvg({ w: 1080, h: 1080, kind: "point", eyebrow: g.kind === "stat" ? "By the numbers" : g.kind === "quote" ? "Field note" : "Ops tip", headline: g.headline, body: g.body, stat: g.stat, dark: g.kind !== "tip" }), { position: 0, width: 1080, height: 1080, meta: { variant: "square", stock: [] } });
    asset(it, "graphic", slideSvg({ w: 1200, h: 627, kind: "point", eyebrow: g.kind === "stat" ? "By the numbers" : "Ops tip", headline: g.headline, body: "", stat: "", dark: g.kind !== "tip" }), { position: 1, width: 1200, height: 627, meta: { variant: "landscape", stock: [] } });
    return it;
  };
  const videoFor = (parent, topic, status, extra = {}, r = REELS.adm) => {
    const it = derived(parent, "video", {
      status, title: `${topic.title} · reel`, ...extra,
      body: {
        caption: `${topic.title}. ${r.caption}`, hashtags: ["TravelOperations", "Dhiti"], scenes: r.scenes,
        voiceover_script: r.scenes.map((s) => s.vo_line).join(" "), voiceover: status === "awaiting_voiceover" ? null : { library_asset_id: "lib-demo", duration: 27.4 },
      },
    });
    asset(it, "video", "demo/departures.mp4", { mime: "video/mp4", width: 1080, height: 1920, meta: { stock: [{ provider: "magnific", id: "553201", title: "Airport departures board" }] } });
    asset(it, "video_poster", "demo/departures.jpg", { mime: "image/jpeg", width: 1080, height: 1920, position: 1 });
    return it;
  };

  const cA = carouselFor(bA, tA, "pending_review");
  graphicFor(bA, tA, "pending_review", { kind: "stat", stat: "₹1.03L", headline: "a month in ADMs, in a worked example", body: "1,800 tickets, a 0.6% ADM rate, ₹9,500 a memo" });
  graphicFor(bA, tA, "pending_review", { kind: "tip", headline: "Check late-day tickets first", body: "While there is still time to void them." });
  videoFor(bA, tA, "awaiting_voiceover");

  const cB = carouselFor(bB, tB, "approved", { approved_at: ago(170), approved_by: "demo-owner@example.com" }, CAROUSELS.rooming);
  graphicFor(bB, tB, "approved", { kind: "quote", headline: "Check twice, send once, confirm in writing.", body: "", attribution: "Dhiti group desk" }, { approved_at: ago(160) });
  graphicFor(bB, tB, "changes_requested", { kind: "stat", stat: "72h", headline: "is the new rooming list cut-off", body: "at large Rajasthan properties" }, { feedback: "Use 48h to match the blog." });
  videoFor(bB, tB, "pending_review", {}, REELS.rooming);

  derived(bC, "carousel", { status: "generating", title: `${tC.title} · carousel`, body: {} });
  const cL1 = carouselFor(pL1, tL1, "published", { created_at: ago(60 * 24 * 8), approved_at: ago(60 * 24 * 6), published_at: ago(60 * 24 * 4), published_url: "https://www.linkedin.com/feed/" }, CAROUSELS.rates);
  const gL2 = graphicFor(pL2, tL2, "published", { kind: "tip", headline: "One reporting pack, sent the same day every month", body: "Clients trust numbers that arrive on time." }, { created_at: ago(60 * 24 * 6), approved_at: ago(60 * 24 * 4), published_at: ago(60 * 24 * 2) });
  graphicFor(pL1, tL1, "approved", { kind: "tip", headline: "Load corporate rates the day the contract lands", body: "Not the day before the first booking." }, { approved_at: ago(60 * 30) });

  // LinkedIn posts (social_posts rows, LINKEDIN.md 2.4), one per blog.
  const SP = (blogItem, o) => ({
    id: id("social"), blog_item_id: blogItem.id, source_item_id: null, platform: "linkedin", recommended_format: "carousel",
    recommendation_reason: "", format: "carousel", caption: "", first_comment: "", status: "pending_review", stage: null,
    comment_status: "none", approved_at: null, approved_by: null, scheduled_for: null, media_urn: null, media_status: null,
    post_urn: null, post_url: null, comment_id: null, comment_urn: null, comment_text_sent: null, attempts: 0, comment_attempts: 0,
    next_attempt_at: null, lock_until: null, last_error: null, published_at: null, created_by: "engine", created_at: ago(60 * 23), updated_at: ago(60 * 2), ...o,
  });
  const socialPosts = [
    SP(bA, { source_item_id: cA.id, recommendation_reason: "5-step checklist: a document post lets readers swipe the steps.", caption: ADM_CAPTION, first_comment: "The full guide, with the five checks and every source:" }),
    SP(bB, { source_item_id: cB.id, status: "approved", approved_at: ago(170), approved_by: "demo-owner@example.com", recommendation_reason: "A checklist with timed steps works best as swipe pages.", caption: ROOMING_CAPTION, first_comment: "The 48-hour rooming list checklist:" }),
    SP(bC, { recommended_format: "graphic", format: "graphic", status: "draft", recommendation_reason: "One strong point works alone as a picture.", caption: "Support quality is a process problem long before it is a people problem.\n\nFull post in the first comment.\n\n#CustomerSupport #TravelOperations", first_comment: "How to fix the process behind repeat contacts:" }),
    SP(pL1, { source_item_id: cL1.id, status: "published", stage: "post_created", comment_status: "posted", approved_at: ago(60 * 24 * 6), published_at: ago(60 * 24 * 5 - 12), post_urn: "urn:li:share:7262011445810556928", post_url: "https://www.linkedin.com/feed/update/urn:li:share:7262011445810556928/", recommendation_reason: "Step-by-step guide: swipe pages work best.", caption: "Corporate hotel rates loaded the day before the first booking is how rate errors start.\n\nLoad them the day the contract lands.\n\nFull guide in the first comment.\n\n#HotelOperations #CorporateTravel", first_comment: "How we load corporate rates without errors:" }),
    SP(pL2, { source_item_id: gL2.id, recommended_format: "graphic", format: "graphic", status: "published", stage: "post_created", comment_status: "failed", comment_attempts: 3, last_error: "LinkedIn was busy and did not take the comment.", approved_at: ago(60 * 24 * 4), published_at: ago(60 * 24 * 3 - 8), post_urn: "urn:li:share:7263770019283745792", post_url: "https://www.linkedin.com/feed/update/urn:li:share:7263770019283745792/", recommendation_reason: "One clear tip works alone as a picture.", caption: "A reporting pack that arrives on the same day every month earns more trust than a prettier one that arrives late.\n\nFull post in the first comment.\n\n#CorporateTravel #TravelOperations", first_comment: "What a good travel reporting pack looks like:" }),
  ];

  const jobs = [
    { id: id("job"), kind: "regenerate", payload: { content_item_id: bC.id, feedback: bC.feedback }, status: "queued", requested_by: "demo-owner@example.com", error: null, created_at: ago(40), started_at: null, finished_at: null },
    { id: id("job"), kind: "publish_now", payload: {}, status: "done", requested_by: "demo-owner@example.com", error: null, created_at: ago(60 * 30), started_at: ago(60 * 29), finished_at: ago(60 * 29) },
    { id: id("job"), kind: "run_weekly", payload: {}, status: "done", requested_by: "schedule", error: null, created_at: ago(60 * 26), started_at: ago(60 * 26), finished_at: ago(60 * 25) },
  ];

  const library = [
    { id: id("lib"), kind: "photo", storage_path: "demo/office.jpg", mime: "image/jpeg", title: "Team at the Saswad office", notes: "Shot in October. OK for covers.", tags: ["team", "office"], content_item_id: null, used_count: 3, uploaded_by: "demo-owner@example.com", created_at: ago(60 * 24 * 12) },
    { id: id("lib"), kind: "photo", storage_path: "demo/manager.jpg", mime: "image/jpeg", title: "Operations lead on a call", notes: "", tags: ["people"], content_item_id: null, used_count: 1, uploaded_by: "demo-owner@example.com", created_at: ago(60 * 24 * 9) },
    { id: id("lib"), kind: "photo", storage_path: "demo/phone.jpg", mime: "image/jpeg", title: "Support desk close-up", notes: "", tags: ["support"], content_item_id: null, used_count: 0, uploaded_by: "demo-owner@example.com", created_at: ago(60 * 24 * 6) },
    { id: id("lib"), kind: "video", storage_path: "demo/departures.mp4", mime: "video/mp4", title: "Departures board b-roll", notes: "", tags: ["airport"], content_item_id: null, used_count: 2, uploaded_by: "demo-owner@example.com", created_at: ago(60 * 24 * 5) },
    { id: id("lib"), kind: "voiceover", storage_path: "demo/voiceover.mp3", mime: "audio/mpeg", title: "Anika · rooming list reel", notes: "Duration 27.4 s", tags: ["voiceover"], content_item_id: null, used_count: 1, uploaded_by: "demo-owner@example.com", created_at: ago(60 * 20) },
  ];

  const settings = {
    // v6 (3 Dec 2026): blogs only. Videos, graphics and carousels are paused, as on the live settings row.
    blogs_per_week: 3, carousels_per_blog: 0, graphics_per_blog: 0, videos_per_blog: 0,
    formats_paused: ["video", "graphic", "carousel"],
    publish_days: ["Monday", "Wednesday", "Friday"],
    audience: "Founders and operations heads at travel agencies, tour operators, TMCs, OTAs, travel-tech companies and hotels in India and abroad.",
    avoid_topics: ["Visa advice", "Pricing comparisons with named competitors"],
    extra_guidance: "Keep examples Indian and specific. Prefer owner photos from the library for people shots.",
    stock_only: true, no_ai_generation: true, storage_sweep_live: false, require_email_code: false,
  };

  // v5: the owner already removed the media of the oldest live blog (its files are gone; text and link stay).
  pL3.media_removed_at = ago(60 * 24 * 2);
  for (let i = assets.length - 1; i >= 0; i--) if (assets[i].content_item_id === pL3.id) assets.splice(i, 1);

  // v5 learning loop (sample data, demo only).
  const lessons = [
    { id: id("lesson"), rule: "Open every blog with a short, real-feeling scenario before any advice.", evidence: "You asked for a scenario opening on 3 of the last 5 blogs. The 2 blogs that opened with one were approved first time.", source_item_ids: [bC.id, pL1.id, pL2.id], confidence: 0.86, scope: "writing", status: "active", created_at: ago(60 * 24 * 9), updated_at: ago(60 * 24 * 2), run_id: runW.id },
    { id: id("lesson"), rule: "Use the same number in the graphic as in the blog, with the same unit.", evidence: "A graphic said 72h while the blog said 48 hours. You sent it back.", source_item_ids: [bB.id], confidence: 0.78, scope: "general", status: "active", created_at: ago(60 * 24 * 5), updated_at: ago(60 * 24 * 1), run_id: runW.id },
    { id: id("lesson"), rule: "Pick cover photos of real offices and people at work, not posed stock smiles.", evidence: "You swapped 2 posed covers for library photos of the team.", source_item_ids: [pL1.id], confidence: 0.64, scope: "stock", status: "active", created_at: ago(60 * 24 * 12), updated_at: ago(60 * 24 * 6), run_id: null },
    { id: id("lesson"), rule: "Keep reel scripts under 30 seconds when read at a normal pace.", evidence: "One voice recording ran to 52 seconds and the reel could not use it.", source_item_ids: [], confidence: 0.45, scope: "video", status: "candidate", created_at: ago(60 * 24 * 4), updated_at: ago(60 * 24 * 4), run_id: runW.id },
    { id: id("lesson"), rule: "Put the main search phrase in the first 100 words.", evidence: "In one blog you moved the search phrase up into the first paragraph.", source_item_ids: [pL2.id], confidence: 0.38, scope: "seo", status: "candidate", created_at: ago(60 * 24 * 3), updated_at: ago(60 * 24 * 3), run_id: runW.id },
    { id: id("lesson"), rule: "Post LinkedIn carousels on Tuesday mornings.", evidence: "Based on one week only.", source_item_ids: [], confidence: 0.3, scope: "linkedin", status: "retired", created_at: ago(60 * 24 * 20), updated_at: ago(60 * 24 * 10), run_id: null },
  ];
  const proposals = [
    { id: id("prop"), created_at: ago(60 * 20), file: "playbook/blog-writing.md", section: "Openings",
      before: "Start with the problem the reader has, in one or two sentences.",
      after: "Start with a short scenario the reader will recognise (a time, a place, what goes wrong), labelled as an example, then name the problem in one sentence.",
      rationale: "You asked for a scenario opening on 3 of the last 5 blogs. Blogs that opened with one were approved first time.",
      lesson_ids: [lessons[0].id], status: "pending", decided_at: null, decided_by: null, applied_at: null, applied_commit: null },
    { id: id("prop"), created_at: ago(60 * 19), file: "playbook/video.md", section: "Script length",
      before: "Write 22 to 35 seconds of script.",
      after: "Write 22 to 30 seconds of script, read at a normal pace.",
      rationale: "A recording that ran long could not be used. A shorter script leaves room for a natural pace.",
      lesson_ids: [lessons[3].id], status: "pending", decided_at: null, decided_by: null, applied_at: null, applied_commit: null },
    { id: id("prop"), created_at: ago(60 * 24 * 8), file: "playbook/stock-selection.md", section: "Covers",
      before: "Prefer bright, clean office photos.",
      after: "Prefer real offices and people at work. Avoid posed smiles and staged handshakes.",
      rationale: "You swapped posed covers for library photos twice.",
      lesson_ids: [lessons[2].id], status: "applied", decided_at: ago(60 * 24 * 7), decided_by: "demo-owner@example.com", applied_at: ago(60 * 24 * 6), applied_commit: "4f2a9c1" },
    { id: id("prop"), created_at: ago(60 * 24 * 15), file: "playbook/linkedin.md", section: "When to post",
      before: "Post at 10:00 on the day the blog goes live.",
      after: "Post carousels on Tuesday at 09:00.",
      rationale: "One carousel posted on a Tuesday had more reactions.",
      lesson_ids: [lessons[5].id], status: "rejected", decided_at: ago(60 * 24 * 14), decided_by: "demo-owner@example.com", applied_at: null, applied_commit: null },
  ];
  const M = (value, unit, kind, note = "") => ({ value, unit, kind, note });
  const card = (week_start, o) => ({ week_start, created_at: ago(60 * 24), metrics: {
    first_pass_approval_rate: M(o.fp, "%", "measured", o.fpn), revision_rounds_avg: M(o.rr, "rounds", "measured"), qa_failures: M(o.qa, "items", "measured"),
    magnific_credits_per_blog: M(null, "credits", "not measured", "No balance check was supplied this week"), storage_used_mb: M(o.mb, "MB", "measured"), storage_pct: M(o.pct, "%", "measured"),
    // Search Console is connected in the demo (as on the Website page and in the digests); only GA4 is not.
    blogs_published: M(o.bp, "blogs", "measured"), gsc_clicks_30d: M(o.gc, "clicks", "measured"),
    gsc_impressions_30d: M(o.gi, "impressions", "measured"), linkedin_engagement_30d: M(o.li, "interactions", "measured"),
  } });
  const scorecards = [
    card(thisMon, { fp: 75, fpn: "3 of 4 pieces were approved the first time", rr: 0.4, qa: 0, mb: 412.6, pct: 40.3, bp: 3, li: 46, gc: 412, gi: 9840 }),
    card(lastMon, { fp: 57, fpn: "4 of 7 pieces were approved the first time", rr: 0.9, qa: 1, mb: 388.1, pct: 37.9, bp: 2, li: 31, gc: 388, gi: 9120 }),
  ];

  return { settings, runs, logs, briefs: [brief, oldBrief], topics, items, assets, jobs, library, socialPosts, lessons, proposals, scorecards, leads: buildLeads(), site: buildSite(), purges: buildPurges(), market: buildMarket(), digests: buildDigests() };
}

/* ---------- Market (v6.10, Module 3). Fictional competitors on example.com / .org / .net, fictional sources and
   quotes. Three weekly briefs: this week's with 5 items, last week's "nothing material", and an older one with 2;
   opportunities in every status; 6 watched competitors (so two more can be confirmed before the limit of 8), 3
   suggested and 1 not watched; page changes over the last 6 weeks; monthly reviews for this month and the last. ---------- */
function buildMarket() {
  const DAY = 86400000;
  const thisMon = weekStartIST();
  const lastMon = addDays(thisMon, -7);
  const oldMon = addDays(thisMon, -14);
  const daysAgo = (d, h = 0) => new Date(Date.now() - d * DAY - h * 3600e3).toISOString();
  const monday = (ws, hhmm = "08:10") => at(ws, hhmm);

  const C = (n, name, host, status, why, extra = {}) => ({
    id: `comp-${String(n).padStart(2, "0")}-demo`, name, website: `https://${host}`, why,
    evidence_url: `https://${host}/about/`, status, owner_note: null, created_at: daysAgo(60 - n), updated_at: daysAgo(30 - n), ...extra,
  });
  const competitors = [
    C(1, "Northdesk Back Office Co", "backoffice.example.com", "confirmed", "Sells ticketing and refund back-office work to travel agencies, the same buyers as Dhiti."),
    C(2, "Tidewell Travel Ops Ltd", "travelops.example.org", "confirmed", "Offers accounts support to tour operators and shows prices on its website."),
    C(3, "Bluepine BPO Partners", "bpo.example.net", "confirmed", "A large outsourcing firm with a travel team; often in the same searches as Dhiti."),
    C(4, "Larkspur Fulfilment Hub", "hub.example.com", "confirmed", "Runs booking support desks for online travel companies."),
    C(5, "Halcyon Process Services", "process.example.org", "confirmed", "Sells reporting and MIS packs to corporate travel teams."),
    C(6, "Brightledger Services", "ledger.example.net", "confirmed", "Does month-end close for hotel groups, one of Dhiti's audiences."),
    C(7, "Westmere Outsourcing Group", "outsourcing.example.com", "proposed", "Started a travel desk this year and now advertises to agencies in India.", { created_at: daysAgo(3), updated_at: daysAgo(3) }),
    C(8, "Quaywise Desk Services", "desk.example.org", "proposed", "Offers night and weekend support for hotels, which overlaps with Dhiti's customer support service.", { created_at: daysAgo(3), updated_at: daysAgo(3) }),
    C(9, "Fernhill Ops Studio", "opsstudio.example.net", "proposed", "Writes about travel back-office work and ranks for the same searches as Dhiti's blog.", { created_at: daysAgo(3), updated_at: daysAgo(3) }),
    C(10, "Coralbay Support Ltd", "support.example.com", "rejected", "Sells help-desk support to many industries, travel among them.", { owner_note: "Not in travel. They only do IT help desks." }),
  ];
  const id = (n) => `comp-${String(n).padStart(2, "0")}-demo`;
  let pn = 0;
  const P = (c, path, label, o = {}) => ({
    id: `cpage-${String(++pn).padStart(2, "0")}-demo`, competitor_id: id(c), url: `${competitors[c - 1].website}${path}`, label,
    last_checked: competitors[c - 1].status === "confirmed" ? daysAgo(0, 5) : null, last_changed: null, last_error: null, ...o,
  });
  const pages = [
    P(1, "/", "Home", { last_changed: daysAgo(9) }), P(1, "/services/", "Services", { last_changed: daysAgo(2) }), P(1, "/pricing/", "Pricing"),
    P(2, "/", "Home"), P(2, "/pricing/", "Pricing", { last_changed: daysAgo(4) }), P(2, "/services/", "Services", { last_changed: daysAgo(40) }),
    P(3, "/", "Home", { last_changed: daysAgo(1) }), P(3, "/travel/", "Travel team"),
    P(4, "/", "Home"), P(4, "/careers/", "Careers", { last_error: "The page did not answer in 20 seconds. It tries again tomorrow." }),
    P(5, "/", "Home"), P(5, "/services/", "Services", { last_changed: daysAgo(20) }),
    P(6, "/", "Home"), P(6, "/hotels/", "Hotels"),
    P(7, "/", "Home"), P(7, "/travel/", "Travel desk"),
    P(8, "/", "Home"), P(9, "/blog/", "Blog"),
    P(10, "/", "Home"),
  ];
  const pageOf = (c, label) => pages.find((p) => p.competitor_id === id(c) && p.label === label).id;
  const CH = (n, c, label, days, added, removed, reviewed, note = null) => ({
    id: `cchange-${String(n).padStart(2, "0")}-demo`, page_id: pageOf(c, label), competitor_id: id(c), detected_at: daysAgo(days, 2),
    added, removed, lines_added: added ? added.split("\n").length : 0, lines_removed: removed ? removed.split("\n").length : 0, reviewed, note,
  });
  const changes = [
    CH(1, 3, "Home", 1, "We now serve hotel groups in Europe\nAsk about our month-end close desk", "", false),
    CH(2, 1, "Services", 2, "Night desk: reissues and refunds from 10 pm to 6 am\nNew: weekend cover for agencies", "Office hours: 9 am to 7 pm", false),
    CH(3, 2, "Pricing", 4, "Starter plan from one desk\nMonthly plans, cancel any time", "Plans on request", true, "Read for this week's brief."),
    CH(4, 1, "Home", 9, "Trusted by 40 agencies", "Trusted by 35 agencies", true),
    CH(5, 5, "Services", 20, "Weekly travel spend report for finance teams", "", true),
    CH(6, 2, "Services", 40, "Hotel accounts support", "Hotel support", true),
  ];

  // Brief items: verified on the brief's Monday; published a few days before.
  const I = (n, ws, kind, title, why, url, o = {}) => ({
    id: `mitem-${String(n).padStart(2, "0")}-demo`, week_start: ws, kind, title, why_it_matters: why, quote: null,
    source_url: url, source_title: null, published_date: addDays(ws, -3), verified_on: ws, competitor_id: null, created_at: monday(ws), ...o,
  });
  const items = [
    I(1, thisMon, "competitor", "Northdesk Back Office Co now runs a night desk for ticket changes",
      "They now offer overnight reissues and refunds for agencies. That is the same work Dhiti's back-office service sells, at hours Dhiti doesn't cover yet.",
      "https://backoffice.example.com/services/night-desk", { quote: "Our night desk handles reissues and refunds from 10 pm to 6 am.", source_title: "Night desk", competitor_id: id(1), published_date: addDays(thisMon, -5) }),
    I(2, thisMon, "market", "Sample survey: travel agencies want help with month-end close",
      "Month-end close is named as the slowest task. Dhiti's accounts and finance support answers exactly this.",
      "https://news.example.org/2026/agency-survey", { quote: "Six in ten agencies said month-end close is their slowest task.", source_title: "Agency survey (sample)" }),
    I(3, thisMon, "regulation", "Example ministry asks for comments on refund timelines",
      "If refunds must be paid faster, agencies will need more help to process them on time.",
      "https://gov.example.net/consultations/refund-timelines", { source_title: "Consultation on refund timelines" }),
    I(4, thisMon, "customer", "Hotel teams in a sample forum ask for help with rate loading",
      "Several posts ask who can load rates across channels. It is a small, repeatable job that fits back-office support.",
      "https://forum.example.com/t/rate-loading-help", { published_date: null }),
    I(5, thisMon, "technology", "A sample booking platform adds a reports API for agencies",
      "Agencies on this platform can now pull their own data. Reporting and MIS packs become easier to build for them.",
      "https://dev.example.org/changelog/reports-api", { source_title: "Changelog" }),
    I(6, oldMon, "regulation", "Example ministry publishes a draft on refund timelines",
      "A first sign that refund rules may tighten next year.", "https://gov.example.net/drafts/refunds", { source_title: "Draft rules" }),
    I(7, oldMon, "market", "Sample report: more corporate travel is booked online",
      "Online booking moves work from agents to back-office checks, which Dhiti can do.", "https://research.example.com/corporate-online", {}),
  ];
  const briefs = [
    { id: "mbrief-03-demo", week_start: thisMon, summary: "Sample brief (made up): a watched competitor opened a night desk, agencies say month-end close is their slowest task, and a refund rule may change.", item_count: 5, nothing_material: false, changes_read: 3, created_at: monday(thisMon) },
    { id: "mbrief-02-demo", week_start: lastMon, summary: "Nothing material this week. The competitor changes were small wording edits.", item_count: 0, nothing_material: true, changes_read: 4, created_at: monday(lastMon) },
    { id: "mbrief-01-demo", week_start: oldMon, summary: "Sample brief (made up): early signs that refund rules may tighten, and more corporate travel booked online.", item_count: 2, nothing_material: false, changes_read: 2, created_at: monday(oldMon) },
  ];
  const O = (n, ws, kind, title, rationale, service, audience, refs, status = "new", o = {}) => ({
    id: `opp-${String(n).padStart(2, "0")}-demo`, week_start: ws, kind, title, rationale, service, audience,
    market_item_ids: refs.map((r) => `mitem-${String(r).padStart(2, "0")}-demo`), status, owner_note: null, used_ref: null,
    created_at: monday(ws, "08:12"), updated_at: monday(ws, "08:12"), ...o,
  });
  const opportunities = [
    O(1, thisMon, "blog_topic", "How travel agencies can close the month in half the time",
      "The survey says month-end close is the slowest task. A practical checklist shows how Dhiti's accounts team helps.",
      "Accounts and finance support", "DMCs, tour operators and agencies", [2]),
    O(2, thisMon, "blog_topic", "What a night desk for ticket changes really needs",
      "A watched competitor now sells a night desk. A clear guide answers the same question for buyers looking at both.",
      "Back-office operations", "Corporate travel and TMCs", [1]),
    O(3, thisMon, "lead_search", "Hotel groups asking for help with rate loading",
      "Hotel teams are asking in public who can load rates for them. Look for hotel groups with that need.",
      "Back-office operations", "Hotels and hospitality", [4]),
    O(4, thisMon, "lead_search", "Agencies on the booking platform with the new reports API",
      "These agencies can now export their data, so a reporting pack is quick to start.",
      "Reporting and MIS", "OTAs and travel technology", [5], "queued", { updated_at: daysAgo(1) }),
    O(5, oldMon, "blog_topic", "Refund timelines: what agencies should prepare now",
      "A draft rule may make refunds faster. A short guide helps agencies get ready.",
      "Back-office operations", "DMCs, tour operators and agencies", [6], "used", { used_ref: "Blog planned for next week: \"Refund timelines: a checklist for agencies\"", updated_at: daysAgo(8) }),
    O(6, oldMon, "lead_search", "Corporate travel teams moving bookings online",
      "Teams that move online need more checks after booking.",
      "Reporting and MIS", "Corporate travel and TMCs", [7], "dismissed", { owner_note: "We already talk to most of these teams.", updated_at: daysAgo(9) }),
  ];

  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const thisMonth = `${today.slice(0, 8)}01`;
  const prevMonth = (() => { const d = new Date(`${thisMonth}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); })();
  // competitor_reviews.data: each strength, weakness and gap is one sentence citing its source as [n] (1-based).
  const src = (host, path, title, v, quote) => ({ url: `https://${host}${path}`, title, verified_on: v, quote });
  const reviews = [
    { id: "creview-02-demo", month: thisMonth, created_at: at(thisMonth, "09:00"), data: {
      summary: "Sample review (made up): competitors are adding night and weekend cover. Nobody publishes clear guides for agencies on month-end close, which is a gap Dhiti can fill.",
      competitors: [
        { competitor_id: id(1), name: "Northdesk Back Office Co",
          strengths: ["They run a night desk for ticket changes [1].", "Their prices are shown on the website [2]."],
          weaknesses: ["Their services page lists no hotel work [1].", "Their site shows no case studies [2]."],
          gaps_for_dhiti: ["Dhiti can offer hotel back-office work, which they do not list [1].", "Dhiti can publish case studies built on dummy data [2]."],
          sources: [
            src("backoffice.example.com", "/services/night-desk", "Night desk", thisMonth, "Our night desk handles reissues and refunds from 10 pm to 6 am."),
            src("backoffice.example.com", "/pricing/", "Pricing", thisMonth, "Plans start from one desk."),
          ] },
        { competitor_id: id(2), name: "Tidewell Travel Ops Ltd",
          strengths: ["They sell simple monthly plans [1]."], weaknesses: ["They offer accounts work only, with no reporting [1]."],
          gaps_for_dhiti: ["Dhiti can sell accounts and reporting together [1]."],
          sources: [src("travelops.example.org", "/pricing/", null, thisMonth, "Monthly plans, cancel any time.")] },
        { competitor_id: id(3), name: "Bluepine BPO Partners",
          strengths: ["They have a large team that works in many languages [1]."], weaknesses: ["Travel is a small part of their work [1].", "They say a new team takes two months to start [2]."],
          gaps_for_dhiti: ["Dhiti can start in days, not months [2].", "Dhiti can show travel know-how in every blog [1]."],
          sources: [
            src("bpo.example.net", "/travel/", "Travel team", thisMonth, "Travel is one of our twelve industries."),
            src("bpo.example.net", "/", "Home", thisMonth, "New teams go live in about eight weeks."),
          ] },
      ],
    } },
    { id: "creview-01-demo", month: prevMonth, created_at: at(prevMonth, "09:00"), data: {
      summary: "Sample review (made up): a quiet month. Two competitors changed their home pages.",
      competitors: [
        { competitor_id: id(1), name: "Northdesk Back Office Co", strengths: ["Agencies know them well [1]."], weaknesses: ["They worked office hours only [1]."], gaps_for_dhiti: ["Dhiti can offer longer hours [1]."],
          sources: [src("backoffice.example.com", "/", "Home", prevMonth, "Office hours: 9 am to 7 pm.")] },
        { competitor_id: id(6), name: "Brightledger Services", strengths: ["They do month-end close for hotels [1]."], weaknesses: ["They do no work for agencies [1]."], gaps_for_dhiti: ["Dhiti can serve agencies and hotels together [1]."],
          sources: [src("ledger.example.net", "/hotels/", "Hotels", prevMonth, "Month-end close for hotel groups.")] },
      ],
    } },
  ];
  return { competitors, pages, changes, items, briefs, opportunities, reviews };
}

/* ---------- Digests (v6.11, Module 4). One weekly digest for last week and one for the week before, and one monthly
   report for last month. Made-up numbers in digest_numbers() shape (frozen when written, like the real table), made-up
   English and a 5-line Marathi summary (Devanagari). Leads are "found", never pipeline; no money anywhere. ---------- */
function buildDigests() {
  const thisMon = weekStartIST();
  const lastMon = addDays(thisMon, -7);
  const oldMon = addDays(thisMon, -14);
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const thisMonth = `${today.slice(0, 8)}01`;
  const prevMonth = (() => { const d = new Date(`${thisMonth}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); })();
  const prevMonthEnd = addDays(thisMonth, -1);
  const RULES = ["Generated leads are not pipeline.", "No revenue or potential revenue is reported.", "MEASURED = counted from our own records; UNAVAILABLE = not connected or no data."];
  const numbers = (start, end, m, clicks) => ({
    period: { start, end, timezone: "Asia/Kolkata" },
    measured: {
      blogs_published: 0, blogs_approved: 0, blogs_waiting_review: 0, leads_generated: 0, leads_reviewed: 0, leads_handed_to_sales: 0,
      leads_accepted_by_sales: 0, leads_meetings_booked: 0, leads_rejected_by_sales: 0, leads_waiting_review: 0, site_issues_open_high: 0,
      site_issues_open: 0, site_issues_fixed: 0, market_items: 0, opportunities_new: 0, opportunities_queued: 0, competitor_changes: 0,
      runs_total: 0, runs_failed: 0, site_checks: 0, storage_pct: 38.2, ...m,
    },
    search_clicks: clicks == null ? { label: "UNAVAILABLE", reason: "Search Console not connected or no data" } : { label: "MEASURED", value: clicks },
    website_sessions: { label: "UNAVAILABLE", reason: "GA4 not connected or no data" },
    estimates: {},
    rules: RULES,
  });
  return [
    {
      id: "digest-w2-demo", kind: "weekly", period_start: lastMon, period_end: addDays(lastMon, 6), created_at: at(thisMon, "09:20"),
      numbers: numbers(lastMon, addDays(lastMon, 6), { blogs_published: 3, blogs_approved: 4, blogs_waiting_review: 3, leads_generated: 12, leads_reviewed: 6, leads_handed_to_sales: 3, leads_accepted_by_sales: 1, leads_meetings_booked: 1, leads_rejected_by_sales: 1, leads_waiting_review: 4, site_issues_open_high: 2, site_issues_open: 6, site_issues_fixed: 2, market_items: 0, opportunities_new: 0, opportunities_queued: 1, competitor_changes: 4, runs_total: 11, runs_failed: 1, site_checks: 7 }, 96),
      english: [
        "# Weekly digest",
        "A steady week. Three blogs went live and two website problems were fixed.",
        "",
        "## What happened",
        "- 3 blogs published and 4 approved.",
        "- 12 leads found. 3 were handed to Sales and 1 meeting was booked.",
        "- 2 website issues fixed. 2 high issues are still open.",
        "- Scout's brief had **nothing material**: the competitor changes were small wording edits.",
        "",
        "## What needs you",
        "- 3 blogs are waiting for your review.",
        "- 3 suggested competitors are waiting for a yes or no on the [Market page](https://www.example.com/market-help).",
        "",
        "## What we could not measure",
        "- Website visits: Google Analytics is not connected yet.",
      ].join("\n"),
      marathi: [
        "या आठवड्यात ३ ब्लॉग लाईव्ह झाले आणि ४ मंजूर झाले.",
        "१२ नवे लीड्स सापडले; त्यातले ३ सेल्सकडे दिले, १ मीटिंग ठरली.",
        "वेबसाइटवरचे २ प्रश्न सोडवले; २ मोठे प्रश्न अजून उघडे आहेत.",
        "स्पर्धकांच्या पेजवर महत्त्वाचा बदल नाही.",
        "३ ब्लॉग तुमच्या रिव्ह्यूसाठी वाट पाहत आहेत.",
      ].join("\n"),
    },
    {
      id: "digest-w1-demo", kind: "weekly", period_start: oldMon, period_end: addDays(oldMon, 6), created_at: at(lastMon, "09:20"),
      numbers: numbers(oldMon, addDays(oldMon, 6), { blogs_published: 2, blogs_approved: 2, blogs_waiting_review: 1, leads_generated: 8, leads_reviewed: 5, leads_handed_to_sales: 2, leads_waiting_review: 3, site_issues_open_high: 0, site_issues_open: 5, site_issues_fixed: 1, market_items: 2, opportunities_new: 2, competitor_changes: 2, runs_total: 9, site_checks: 7 }, 81),
      english: "# Weekly digest\nA quiet week.\n\n## What happened\n- 2 blogs published.\n- 8 leads found; 2 handed to Sales.\n- Scout found 2 items and suggested 2 ideas.",
      marathi: "या आठवड्यात २ ब्लॉग लाईव्ह झाले.\n८ नवे लीड्स सापडले; २ सेल्सकडे दिले.\nस्काउटने २ नवीन गोष्टी सांगितल्या.",
    },
    {
      id: "digest-m1-demo", kind: "monthly", period_start: prevMonth, period_end: prevMonthEnd, created_at: at(thisMonth, "10:05"),
      numbers: numbers(prevMonth, prevMonthEnd, { blogs_published: 11, blogs_approved: 13, blogs_waiting_review: 3, leads_generated: 41, leads_reviewed: 22, leads_handed_to_sales: 9, leads_accepted_by_sales: 4, leads_meetings_booked: 2, leads_rejected_by_sales: 2, leads_waiting_review: 4, site_issues_open_high: 2, site_issues_open: 6, site_issues_fixed: 5, market_items: 9, opportunities_new: 8, opportunities_queued: 4, competitor_changes: 14, runs_total: 47, runs_failed: 3, site_checks: 30 }, 388),
      english: [
        "# Monthly leadership report",
        "Studio kept a steady pace: 11 blogs went live and Sales received 9 leads to look at.",
        "",
        "## Highlights",
        "- 11 blogs published, 13 approved.",
        "- 41 leads found: 9 went to Sales, 4 were accepted and 2 meetings were booked.",
        "- 5 website issues fixed. 2 high issues are open.",
        "- Scout watched 6 competitors and saw 14 page changes. Two added night or weekend cover.",
        "",
        "## Risks",
        "- 3 Studio runs did not finish. Each was run again.",
        "- Website visits are not measured until Google Analytics is connected.",
        "",
        "## Next month",
        "- Decide on the 3 suggested competitors.",
        "- Connect Google Analytics so visits can be counted.",
      ].join("\n"),
      marathi: [
        "या महिन्यात ११ ब्लॉग लाईव्ह झाले आणि १३ मंजूर झाले.",
        "४१ लीड्स सापडले; ९ सेल्सकडे गेले, ४ स्वीकारले, २ मीटिंग ठरल्या.",
        "वेबसाइटवरचे ५ प्रश्न सोडवले; २ मोठे प्रश्न उघडे आहेत.",
        "स्पर्धक रात्री आणि वीकेंडची सेवा सुरू करत आहेत.",
        "पुढच्या महिन्यात Google Analytics जोडणे गरजेचे आहे.",
      ].join("\n"),
    },
  ];
}
