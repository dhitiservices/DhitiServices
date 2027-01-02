# Go-live status (Dhiti marketing system)

> **2 Jan 2027:** this page describes December 2026. The current state, the switch-on order and the checks are in `STUDIO-V8.md`.

Checked on 2026-12-01 (about 03:30 UTC) with read-only checks: Supabase SQL and logs, GitHub Actions runs,
the Netlify project, the scheduled tasks list and the public website. All times are UTC. Every fact below is
`measured` unless it says otherwise. Contract: `ARCHITECTURE.md` (v3.1, v3.2, v5).

Short version: the system is live. The owner signs in on the real site, the publisher Action works, and the website
runs the new code. Five small owner steps are left (section "Owner steps").

## Status by step

| # | Step | Status | Evidence or what to do |
|---|---|---|---|
| 1 | Dashboard on Netlify (`dhiti-studio`) | **Done** | Site `https://dhiti-studio.netlify.app`, deploy `6b0b0154…` "ready", made by upload on 28 Nov 16:29, not linked to Git (no commit, no branch), so no Git build can replace it with a fontless one. Visitor access: Netlify team SSO for all deploys. Leave it as it is. |
| 1a | Next dashboard deploy | **Waiting on owner** | See "How to deploy the dashboard" below. The live deploy is from 28 Nov, so the v5 screens (storage meter, Lessons, Playbook updates, Remove media) are not live yet. |
| 2.1 | Supabase Site URL and Redirect URL | **Done** | Auth logs: up to 28 Nov 16:12 the login emails pointed to `http://localhost:3000`; the owner saved auth settings at 16:14 and 16:15; from 16:20 every request points to `https://dhiti-studio.netlify.app`. A request with no redirect on 30 Nov 19:13 also showed this address, so it is the Site URL. |
| 2.2–2.4 | Email code in templates, OTP length 6 and expiry 600 s, lower rate limits | **Waiting on owner (2-minute check)** | Logs cannot show these settings. The two saves on 28 Nov suggest they were done (estimate). Owner: open the pages in the table below and look. |
| 2.5 | No unconfirmed users | **Done** | SQL: 1 user, 0 unconfirmed, 1 allowlisted address. |
| 3.1–3.2 | Publisher token and GitHub secret `DHITI_ENGINE_TOKEN` | **Done** | Action run on 30 Nov 12:59 got HTTP 200 from the engine as a `publisher` token and printed `approved blogs: 0, due now: 0, publish_now jobs: 0` (no missing-secret warning). Live publisher tokens: `github publish` and `github publish v2` (both expire Nov 2027). |
| 3.3 | Let the Action push to `main` | **Not needed** | `main` is not protected and has no rulesets; the workflow has `contents: write`. |
| 3.4 | Old token `github publish` (the first one) | **Waiting on owner** | Still active. The lead's notes say the Action uses `github publish v2`, so the old one is spare (the logs do not name the token, so this is not measured). It has not been revoked because the owner has not said yes. |
| 4 | Merge into `main` | **Done** | `main` has `marketing/` and `.github/workflows/marketing-publish.yml` (main is at `093791f`). The v5 work is still on `marketing-automation` and is not part of go-live. |
| 4a | Render deployed `main` | **Done** | `https://www.dhitiservices.com/blog/customer-support-playbook/` has `BreadcrumbList` JSON-LD (Last-Modified 30 Nov 07:02). The blog index has `Blog` + 26 `BlogPosting` entries; it has no breadcrumb by design (the build adds it to article pages only). |
| 4b | Publisher runs every 30 minutes | **Done, but slower than planned** | The cron is `*/30`, but GitHub ran it only 6 times from 28 Nov 22:41 to 30 Nov 12:59 (about every 6 to 10 hours), all green. Engine logs show no other publisher calls. GitHub's free scheduler skips runs when busy. From v5.1 the daily run (PLAYBOOK.md section 6, step 0) publishes every approved blog whose time has come, not only ones more than 2 hours late, so a blog goes live at its time or at the next daily run (10:07 IST), whichever is first. The scheduled task's own prompt still says "2 hours late"; the lead should update it to match (not changed here). To post on time: GitHub → Actions → "Marketing publish" → Run workflow. |
| 5 | Scheduled tasks | **Done (changed plan)** | "Dhiti daily marketing run": on, every day 10:07 IST, runs in the lead's session (publish fallback, revisions, weekly on Mondays). Last run 30 Nov 04:37, succeeded. "Dhiti weekly content" and "Dhiti daily revisions" (fresh sessions) are off on purpose, so two runs never clash. |
| 6.1–6.2 | Owner signs in on the real site | **Done** | Password sign-ins from `https://dhiti-studio.netlify.app` on 28 Nov 17:06 and 30 Nov 18:52, both HTTP 200 (owner's account, Windows Chrome). First sign-in by email link on 28 Nov 16:12. |
| 6.3 | Turn off new sign-ups | **Waiting on owner** | Public auth settings show `disable_signup: false`. Strangers are still blocked by the database (`gate_signup`), but turning this off closes the last gap. |
| 6.4 | Account check | **Done (rule changed)** | 1 user, confirmed. The owner now has a password (chosen by the owner; commit `ac5598c`). `strip_password` now runs on INSERT only, so nobody can plant a password at sign-up, and the signed-in owner can change it in Settings. "Extra safety" (email code required) is off; the owner can turn it on in Settings. |
| 6.5 | Other emails get no access | **Done (tested earlier)** | Logs from 28 Nov: stranger sign-ups and codes were refused ("Sign-ups are closed", 422 for OTP). |
| 6.6 | Review the waiting content | **Waiting on owner** | Ready for review: 4 blogs, 1 carousel, 2 graphics. 1 reel needs the owner's voice. 1 video failed on 30 Nov (old files are cleaned up after 7 days). No queued jobs. |
| 6.7 | Sign out everywhere / idle lock | **Done** | A sign-out from the real site on 28 Nov 17:43 is in the logs. |
| 6.8 | First blog goes live | **Waiting on owner** | Happens after the owner approves a blog and its time comes (see 4b). |
| — | One password sign-in from a command-line tool | **Waiting on owner (confirm)** | 28 Nov 16:27: a password sign-in to the owner's account came from `curl` (not a browser), one minute before the dashboard deploy, from an address range that the build sessions also used that day. It was most likely a setup test. If the owner did not share the password for that test, change the password in Studio → Settings → Password. |

## Owner steps

| What | Where to click | Why |
|---|---|---|
| Turn off new sign-ups | Supabase → project `yexxrcgxhwsopssfyylo` → Authentication → Sign In / Providers → "Allow new users to sign up" → off → Save | Your account already exists. This closes the last way for someone else to try to make an account. Your password and email codes keep working. |
| Check the email-code settings | Supabase → Authentication → Email Templates ("Magic Link" and "Confirm signup" contain `Your code: {{ .Token }}`); Providers → Email (OTP length 6, expiry 600); Rate Limits (for example 5 emails and 15 verifications per hour) | You use email codes when you forget the password or turn on Extra safety. These settings keep them short-lived and hard to guess. |
| Say yes or no to removing the old token | Tell the lead "revoke the old github publish token". It runs: `update public.engine_tokens set revoked = true where label = 'github publish';` (exact label, so `github publish v2` is not touched) | A spare key that can publish should not stay active. The Action uses the v2 token. |
| Confirm the 28 Nov 16:27 command-line sign-in | Nothing to click if it was the setup test. If not: Studio → Settings → Password → Change password | Makes sure only you know the password. |
| Review content and record the reel voice | Studio (`https://dhiti-studio.netlify.app`) → Home | 4 blogs, 1 carousel and 2 graphics are ready; 1 reel needs your voice. Nothing posts without your Approve. |
| Deploy the dashboard when the lead says the new version is ready | Your laptop (steps below) | Only your laptop has the licensed fonts. |

## How to deploy the dashboard (owner's laptop only)

The dashboard must be deployed from the owner's laptop. The SF Pro Display fonts are licensed, so they are kept out
of the repo (gitignored, never committed). The last deploy (28 Nov) was made from a cloud session that still had the
font files. A cloud session or Git build made later will not have them, so it would ship a build with no fonts.

1. Copy `SF-Pro-Display-Regular.otf`, `SF-Pro-Display-Medium.otf` and `SF-Pro-Display-Bold.otf` into
   `marketing/dashboard/public/fonts/` (in an up-to-date copy of the repo, on the branch the lead names).
2. Run:
   ```bash
   cd marketing/dashboard && npm ci && npm run build && npx netlify deploy --prod --dir dist
   ```
   Before the last command, `ls dist/fonts` must list the 3 `.otf` files. Run it from `marketing/dashboard` so
   `netlify.toml` (CSP, HSTS, noindex) is used. Do not set `VITE_DEMO`.
3. Check: open the site, DevTools → Network: the 3 font files load with 200; no CSP errors in the console.
4. Keep the Netlify site unlinked from Git and keep visitor access on team SSO.

## Notes for the lead

- Fixed in v5.1: `ARCHITECTURE.md` v3.1/v3.1.1 and `dashboard/README.md` now say what is live: password or email-code
  sign-in, `strip_password` on INSERT only (checked: the trigger is `BEFORE INSERT ON auth.users`), and the
  "Extra safety" switch (`public.session_ok()`, used by `is_team()`; checked 1 Dec 2026).
- The publisher cron runs far less often than every 30 minutes (see 4b); the daily run is the fallback.
- v5.1 (ARCHITECTURE.md "v5.1 addendum"): nothing in storage is deleted until the owner turns on "Automatic
  clean-up" in Settings (off by default; every sweep only lists until then). Lessons a run saves wait for the owner's
  Confirm. Playbook updates are recorded only for a commit that makes exactly that one change. The `metrics` function
  (Search Console, D8) is meant to be deployed dormant (it does nothing until the owner adds the Vault secret
  `gsc_service_account`); check the deployed function list before telling the owner it exists.

## Rules that stay true after go-live

- Nothing is public without the owner's Approve.
- Magnific: only `stock_search`, `stock_get`, `stock_download` (plus the read-only `account_balance`). No generation of any kind.
- The owner provides photos and voiceovers through Library in the dashboard.
- Dashboard font: SF Pro Display only (never committed). Creatives: Inter (embedded).
- Only the publishable key is in the bundle. The owner's address is never written into the repo.
- No secrets, fonts, lead or client data in the repo. No paid services without asking.
