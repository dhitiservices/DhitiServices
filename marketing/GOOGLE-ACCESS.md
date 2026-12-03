# Google access for the Website & SEO report (owner steps)

The daily **Site report** GitHub Action reads Search Console and Google Analytics 4 with a Google
**service account**: a robot Google account that you give read-only access, the same way you would add a
colleague. It can only read reports. It cannot change the website, Search Console or GA4 settings.

The same service account also feeds the **Live now** and **Today so far** panels on the dashboard's Website page
(section D).

Until these steps are done the report still runs (site checks, uptime and PageSpeed Insights), and shows
Search Console and GA4 as **UNAVAILABLE**. Until section D is done, the Live now and Today so far panels show
**UNAVAILABLE** with the reason (for example, which Supabase secret is missing). Nothing is estimated in the
meantime.

Everything here is free. No billing account is needed.

> Never paste the key file, or any part of it, into a chat, an e-mail, a document or the repository.
> The only places it goes are GitHub's secret form (step 9) and Supabase's secret form (step 13).

## A. Create the service account (Google Cloud, about 10 minutes)

1. Open https://console.cloud.google.com and sign in with the Google account that manages Dhiti's website.
2. Click the project picker at the top of the page, then **New project**. Name it `dhiti-site-report` and click
   **Create**. Make sure the new project is selected in the picker afterwards.
3. Go to **APIs & Services > Library**. Search for **Google Search Console API**, open it and click **Enable**.
   Go back to the Library, search for **Google Analytics Data API**, open it and click **Enable**.
4. Go to **IAM & Admin > Service accounts** and click **Create service account**.
   - Name: `dhiti-site-report`. Click **Create and continue**.
   - "Grant this service account access to project": leave it empty (no roles are needed). Click **Continue**,
     then **Done**.
5. Click the new service account in the list. Copy its **email** (it ends in `.iam.gserviceaccount.com`); you need
   it in steps 6 and 7.
6. Still on that service account, open the **Keys** tab, click **Add key > Create new key**, choose **JSON** and
   click **Create**. A `.json` file downloads to your computer. Keep it private.
   (If Google says key creation is disabled by an organisation policy, ask whoever manages your Google Workspace
   to allow it for this one project.)

## B. Give it read-only access

7. **Search Console**: open https://search.google.com/search-console and select the `dhitiservices.com`
   property. Go to **Settings > Users and permissions > Add user**. Paste the service-account email, set
   **Permission: Restricted**, and click **Add**. (You must be an Owner of the property to add users.)
8. **GA4**: open https://analytics.google.com, choose the Dhiti property, click **Admin** (gear icon, bottom
   left). Under **Property**, open **Property access management**, click **+ > Add users**. Paste the
   service-account email, untick "Notify new users by email", choose the role **Viewer**, and click **Add**.
   While you are in Admin, open **Property details** (or **Property settings**) and copy the **Property ID**: a
   number such as `123456789`. It is not the `G-...` measurement ID and not the `GTM-...` container ID.

## C. Put the key and settings into GitHub

9. Open https://github.com/dhitiservices/DhitiServices/settings/secrets/actions (repository **Settings >
   Secrets and variables > Actions**), stay on the **Secrets** tab and click **New repository secret**.
   - Name: `GOOGLE_SA_JSON`
   - Secret: open the downloaded `.json` file in a plain text editor (Notepad, TextEdit), select everything, copy,
     and paste it into the box. Click **Add secret**.
   - Then delete the downloaded file from your computer (or keep it only in a password manager).
10. Optional, for a higher PageSpeed Insights quota: in Google Cloud, **APIs & Services > Library**, enable
    **PageSpeed Insights API**; then **APIs & Services > Credentials > Create credentials > API key**. Click
    **Edit API key**, under "API restrictions" choose **Restrict key** and tick only **PageSpeed Insights API**,
    and save. Add it in GitHub as a secret named `PSI_API_KEY`. Without it PageSpeed still runs, but Google may
    sometimes answer "quota exceeded", which the report then shows as UNAVAILABLE for that day.
11. On the same GitHub page open the **Variables** tab and click **New repository variable** twice:
    - `GA4_PROPERTY_ID` = the number from step 8 (digits only).
    - `GSC_PROPERTY` = `sc-domain:dhitiservices.com` if the Search Console property is a **Domain** property
      (the usual case; this is also the default if you skip it), or `https://www.dhitiservices.com/` (with the
      final slash) if it is a **URL-prefix** property.
12. The secret `DHITI_ENGINE_TOKEN` already exists (it is the publisher token the blog publisher uses). The site
    report uses it to save its results. Nothing to do.

## D. Live visitors in the dashboard (Supabase, 3 minutes)

This uses the same service account and the same read-only **Viewer** access from step 8. No new permission and no
cost: the GA4 realtime and daily reports are free.

13. Open https://supabase.com/dashboard, choose the project `yexxrcgxhwsopssfyylo`, then **Edge Functions >
    Secrets** (in some versions it is **Project Settings > Edge Functions**). Add two secrets:
    - `GOOGLE_SA_JSON` = the whole contents of the same `.json` key file as step 9 (open it in a plain text editor,
      select everything, copy, paste). If you already deleted the file, create a new key (step 6), put it in both
      GitHub (step 9) and here, then delete the file again. Then delete the old key in Google Cloud (service
      account > **Keys**) so only the new one works.
    - `GA4_PROPERTY_ID` = the number from step 8 (digits only).
    Click **Save**.
14. Open the dashboard and go to the **Website** page. It now shows:
    - **Live now**: visitors in the last 30 minutes, minute by minute, with their countries, the pages they are on
      and their devices.
    - **Today so far**: today's visits, visitors, engaged visits and key events, by country and by channel.
    Both refresh every minute while the page is open. The numbers come straight from Google Analytics. If a panel
    says UNAVAILABLE, it gives the reason: a missing secret (step 13), no access (step 8) or a wrong property ID
    (step 8). If it says "Live analytics is not switched on yet on the server", the `site-live` function has not
    been deployed yet. That is a step for whoever runs the deploys, not for you; the secrets you saved are used as
    soon as it is.

## E. Run it by hand and check

15. Open https://github.com/dhitiservices/DhitiServices/actions, choose **Site report** on the left, click
    **Run workflow**, keep the branch `main`, tick **Also build the weekly report now** if you want the weekly
    report straight away, and click **Run workflow**.
16. After a few minutes, open the run. The summary shows each source as `ok`, `not_connected` or `error`, with
    a plain reason. Typical reasons and fixes:

| Shown | What to do |
|---|---|
| `GOOGLE_SA_JSON secret is not set` | Step 9. |
| `GOOGLE_SA_JSON is not valid JSON` / `is not a service-account key file` | Paste the whole file again (step 9), including the first `{` and last `}`. |
| `Google refused the service-account key` | The key was deleted or disabled. Create a new key (step 6) and replace the secret. |
| `the Search Console API is not enabled` / `the Google Analytics Data API is not enabled` | Step 3, then wait 5 minutes. |
| `the service account has no access to the Search Console property ...` | Step 7, and check `GSC_PROPERTY` (step 11). |
| `the service account has no access to GA4 property ...` | Step 8, and check `GA4_PROPERTY_ID` (step 11). |
| `GA4_PROPERTY_ID repository variable is not set` | Step 11. |
| `PageSpeed Insights quota exceeded` | Optional step 10. |

The Action then runs by itself every day at 08:07 IST and builds the weekly report every Monday. Scheduled runs
only start from the `main` branch, so the workflow file must be on `main`.

## Taking access away

Remove the service-account email from Search Console (Settings > Users and permissions) and GA4 (Property access
management), or delete the key in Google Cloud (service account > Keys). The report and the Live now and Today so
far panels then show UNAVAILABLE again; nothing else breaks. To remove the key from Supabase as well, delete the
`GOOGLE_SA_JSON` secret there (step 13).
