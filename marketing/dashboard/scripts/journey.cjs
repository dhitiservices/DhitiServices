// The owner's day, end to end, on the demo build (sample data, no network): npm run build:demo, then
//   npx vite preview --outDir dist-demo --port 4801 --host 127.0.0.1 &   node scripts/journey.cjs [base]
// Exits 1 when a step fails. Takes about half a minute.
const { chromium } = require("playwright");
const base = process.argv[2] || "http://127.0.0.1:4801";
const results = [];
const init = () => { sessionStorage.setItem("dhiti.demo", "1"); if (!sessionStorage.getItem("dhiti.demo.session")) sessionStorage.setItem("dhiti.demo.session", JSON.stringify({ user: { id: "demo-user", email: "owner@example.com" } })); localStorage.setItem("dhiti.lastActive", String(Date.now())); };
(async () => {
  const b = await chromium.launch();
  const open = async (path, { w = 1440, h = 900, off } = {}) => {
    const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 800, hasTouch: w < 800, reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
    await c.addInitScript(init);
    if (off) await c.addInitScript(() => sessionStorage.setItem("dhiti.demo.v8", "off"));
    const p = await c.newPage(); p.setDefaultTimeout(6000); p.errors = [];
    p.on("pageerror", (e) => p.errors.push(String(e))); p.on("console", (m) => m.type() === "error" && p.errors.push(m.text()));
    await p.goto(base + path, { waitUntil: "domcontentloaded" }); await p.waitForSelector("main h1", { timeout: 8000 });
    return p;
  };
  const T = (p, id) => p.locator(`[data-testid="${id}"]`);
  const ok = (v, m) => { if (!v) throw new Error(m); };
  const step = async (name, f) => { try { await f(); results.push([true, name]); } catch (e) { results.push([false, name, String(e.message).split("\n")[0]]); } };
  const go = async (p, path) => { await p.evaluate((x) => { history.pushState({}, "", x); dispatchEvent(new PopStateEvent("popstate")); }, path); await p.waitForTimeout(250); };

  const jobs = [
    ["Today shows up to three actions, each with a reason and a button", async () => { const p = await open("/"); await T(p, "top-action").first().waitFor(); const n = await T(p, "top-action").count(); ok(n > 0 && n <= 3, `${n} actions`); ok(!(await p.textContent("main")).includes("You're done"), "says done while work waits"); await T(p, "top-action").nth(1).getByRole("button").click(); await T(p, "content-list").waitFor(); ok((await p.textContent("main")).includes("Past its date"), "late posts not shown"); ok(!p.errors.length, p.errors[0]); }],
    ["A late update written from an older version can't be given a new date, only taken back", async () => { const p = await open("/content/item-late-update"); await T(p, "next-step").waitFor(); ok(!(await T(p, "give-date").count()), "new date offered"); await T(p, "take-back").click(); await p.waitForSelector('[data-testid="content-detail"][data-stage="review"]', { timeout: 5000 }); }],
    ["A late new post gets a new date and is scheduled again", async () => { const p = await open("/content/item-late-new"); await T(p, "give-date").click(); await T(p, "save-date").click(); await p.waitForFunction(() => /Planned for/.test(document.querySelector('[data-testid="next-step"]')?.textContent || ""), undefined, { timeout: 6000 }); await go(p, "/calendar"); await p.waitForSelector('[data-testid="cal-month"]'); }],
    ["Channel post: preview, yes, copy with tagged link, link pasted, shown as posted", async () => {
      const p = await open("/content?pack=review"); await T(p, "content-row").first().click(); await T(p, "channel-approve").click(); await T(p, "channel-posted").waitFor();
      await T(p, "channels").getByRole("button", { name: /Copy to post/ }).click(); const clip = await p.evaluate(() => navigator.clipboard.readText()); ok(/utm_source=/.test(clip), "no tagged link in the copied text");
      await T(p, "channel-posted").click(); await p.locator('input[type="url"]').fill("not a link"); ok(await T(p, "channel-save").isDisabled(), "accepted a wrong link");
      await p.locator('input[type="url"]').fill("https://www.linkedin.com/feed/update/urn:li:activity:1"); await T(p, "channel-save").click();
      await p.waitForFunction(() => document.querySelector('[data-testid="channel-status"]')?.textContent === "Posted", undefined, { timeout: 5000 }); ok(!(await T(p, "channel-posted").count()), "can be posted again");
      ok(await p.evaluate(() => document.activeElement?.textContent === "Posted"), "keyboard focus is not on the new status"); ok(await T(p, "channel-fix-link").count(), "a wrong link can't be corrected");
    }],
    ["A link to another site is refused for a LinkedIn post", async () => { const p = await open("/content?pack=review"); await T(p, "content-row").first().click(); await T(p, "channel-approve").click(); await T(p, "channel-posted").click(); await p.locator('input[type="url"]').fill("https://www.google.com/"); ok(await T(p, "channel-save").isDisabled(), "accepted a google link"); }],
    ["A channel post can be dropped, and it leaves the list", async () => { const p = await open("/content?pack=review"); await T(p, "content-row").first().click(); await T(p, "channel-drop").click(); await p.getByRole("button", { name: "Drop it" }).click(); await p.waitForFunction(() => !document.querySelector('[data-testid="channel-status"]'), undefined, { timeout: 5000 }); }],
    ["A stale update taken back and approved again never says 'Planned for'", async () => { const p = await open("/content/item-late-update"); await T(p, "take-back").click(); await p.waitForTimeout(700); await go(p, "/review/item-late-update"); await p.waitForTimeout(700); const yes = p.getByRole("button", { name: /^Approve/ }); if (await yes.count() && await yes.first().isEnabled()) { await yes.first().click(); await p.waitForTimeout(900); } await go(p, "/content/item-late-update"); await p.waitForTimeout(500); ok(!/Planned for/.test(await T(p, "content-detail").textContent()), "it says it goes live"); }],
    ["Growth shows the month's goal with what was measured", async () => { const p = await open("/growth"); await T(p, "goal").waitFor(); ok(/Goal/.test(await T(p, "goal").textContent()), "no goal"); }],
    ["Growth: start a test, then write its result", async () => { const p = await open("/growth"); await T(p, "start-test").first().click(); await T(p, "save-test").click(); await p.waitForTimeout(900); ok((await T(p, "tracked").textContent()).includes("Running"), "not running"); await T(p, "tracked").getByRole("button", { name: "Write the result" }).first().click(); await p.locator("textarea").fill("Sample result"); await T(p, "save-test").click(); await p.waitForTimeout(900); ok((await T(p, "tracked").textContent()).includes("Worked"), "result not saved"); ok(!p.errors.length, p.errors[0]); }],
    ["Lead follow-up: set a next step, see it in the list", async () => { const p = await open("/leads"); await p.locator('[data-testid="leads-page"] a[href^="/leads/"], [data-testid^="lead-row"]').first().waitFor(); const late = await T(p, "followups").locator("li").count(); ok(late >= 1, "no follow-ups"); await T(p, "followups").locator("a").first().click(); await T(p, "followup-edit").click(); await T(p, "followup-step").fill("Send the sample checklist"); await T(p, "followup-save").click(); await p.waitForFunction(() => /Send the sample checklist/.test(document.querySelector('[data-testid="followup-card"]')?.textContent || ""), undefined, { timeout: 5000 }); }],
    ["Asking for new blogs needs its own yes: a held key, Escape and Cancel ask for nothing", async () => { const p = await open("/"); await p.waitForTimeout(600); await p.keyboard.press("Control+k"); await p.getByRole("dialog").waitFor(); await p.keyboard.type("blogs now"); await p.getByRole("dialog").getByText("Ask for this week's blogs").waitFor(); for (let i = 0; i < 25; i++) { await p.keyboard.down("Enter"); await p.waitForTimeout(30); } await p.keyboard.up("Enter"); await p.waitForTimeout(400); const box = p.getByRole("dialog"); ok((await box.innerText()).includes("Ask for this week's blogs?"), "the question did not stay open"); await p.keyboard.press("Escape"); await p.waitForTimeout(400); ok(await T(p, "ask-blogs").getByRole("button").count() === 1, "a request was made"); await T(p, "ask-blogs").getByRole("button").click(); await box.getByRole("button", { name: "Cancel" }).click(); await p.waitForTimeout(400); ok(await T(p, "ask-blogs").getByRole("button").count() === 1, "a request was made after Cancel"); await T(p, "ask-blogs").getByRole("button").click(); await box.getByRole("button", { name: "Ask for them" }).click(); await T(p, "ask-blogs").getByText("were asked for").waitFor(); }],
    ["Calendar: earlier months are the history, an event opens its post", async () => { const p = await open("/calendar"); await p.getByRole("button", { name: "Previous month" }).click(); await p.waitForTimeout(300); ok(await p.locator('[data-kind="live"]').count() > 3, "no history"); await p.locator('[data-testid="cal-event"]').first().click(); await T(p, "content-detail").waitFor(); }],
    ["Search finds a live article by keyboard", async () => { const p = await open("/"); await T(p, "top-action").first().waitFor(); await p.keyboard.press("Control+k"); await p.keyboard.type("bsp reconciliation", { delay: 10 }); await p.waitForTimeout(400); await p.keyboard.press("Enter"); await T(p, "content-detail").waitFor(); }],
    ["Before the database part is applied, the app says so and nothing breaks", async () => { for (const r of ["/", "/growth", "/content/bsp-reconciliation-travel-agencies"]) { const p = await open(r, { off: true }); await p.waitForTimeout(900); if (r.startsWith("/content")) ok((await T(p, "channels-off").textContent()).includes("not switched on"), "no message"); ok(!p.errors.length, p.errors[0]); } }],
    ...["/", "/review", "/content", "/content/bsp-reconciliation-travel-agencies", "/calendar", "/growth", "/leads", "/settings", "/website", "/reports", "/lessons", "/research", "/market", "/team", "/library", "/published", "/ready"].map((r) => [`Phone ${r}: no error, nothing wider than the screen`, async () => { const p = await open(r, { w: 390, h: 844 }); await p.waitForTimeout(900); const wide = await p.evaluate(() => document.documentElement.scrollWidth); ok(wide <= 390, `${wide} px wide`); ok(!p.errors.length, p.errors[0]); await p.context().close(); }]),
  ];
  const queue = [...jobs];
  await Promise.all([1, 2, 3].map(async () => { for (let j; (j = queue.shift());) await step(...j); }));
  await b.close();
  for (const [good, name, why] of results.sort((a, b2) => a[0] - b2[0])) console.log(`${good ? "ok  " : "FAIL"} ${name}${why ? `: ${why}` : ""}`);
  const bad = results.filter((r) => !r[0]).length;
  console.log(`${results.length - bad} of ${results.length} passed`);
  process.exit(bad ? 1 : 0);
})();
