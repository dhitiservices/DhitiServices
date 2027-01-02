# Dhiti Studio: every old feature, and where it is now

Before = the dashboard of 7 December 2026 (`c03777b`). Now = the live dashboard of 2 January 2027, released in two steps:
`061406e` (Netlify deploy `6b38f7f6`) and the update `562eb22` (deploy `6b39044d`, live now). Line numbers of “now” are of
`061406e`, unless the cell names `562eb22`. Every row was read in the code of both versions; the number after “:” is the line. Files are under
`marketing/dashboard/src/` unless the cell says otherwise.

| Status | Rows | Meaning |
| --- | --- | --- |
| SAME | 156 | Works as before |
| IMPROVED | 29 | Still there, and better |
| MOVED | 32 | In another place, or merged with something |
| ADDED | 43 | New in V8, live |
| BACK | 9 | The redesign lost it by mistake. Live again with the update |
| BRANCH-ONLY | 5 | New, and not live |
| BLOCKED | 5 | Live but off on purpose, until the database step |
| RETIRED | 16 | Gone. The row says why it is not needed now; some of these were side effects of the redesign, looked at and left out |
| All | 295 | |

**Live check** says how far the live app itself was looked at on 2 January 2027, signed in and without saving anything:
“Checked” = this exact thing was seen; “Screen opened” = its screen was opened and worked, not each button on it;
“More tools opened” = the group was opened, but it is not on record which of its screens were looked at; “Live, not looked at on its own” = part of the second update, which was looked at after a refresh, but this thing was not named; “Code only” = not looked at live. Buttons that save, publish or send were not pressed live. The main ones were tried on made-up data
(31 browser steps in `marketing/dashboard/scripts/journey.cjs`), not every single one.

## Where things live now

| Main menu | What is in it |
| --- | --- |
| Today | What to do first, what waits for a yes, what goes out next, traffic and leads, whether the jobs run |
| Review | Read, edit, approve, send back, turn down |
| Content | Every post from idea to results; one page per post; channel posts (off) |
| Calendar | The month: went live, updated, approved, waiting, planned |
| Growth | Search, visits, enquiries, the January goal, what to try next |
| Leads | Companies, contacts, hand over to Sales; follow-ups (off) |
| Settings | Account, publishing days, LinkedIn, storage, history |

| More tools | Old name |
| --- | --- |
| Website checks | Website |
| Reports | Reports; with the weekly scorecard, which was on Today |
| Guides & lessons, Research, Market, Library, To post | The same |
| Automations | AI Team |
| Live files | Live |

## 1. Getting around: menu, phone bar, search, addresses

All 19 old addresses still open the same screen. None was redirected. An unknown address still goes to Today.

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Addresses | Address / | SAME | Still opens: Today | Screen opened | App.jsx:208 | App.jsx:209 |
| Addresses | Address /review | SAME | Still opens: Review | Screen opened | App.jsx:209 | App.jsx:210 |
| Addresses | Address /review/:id | SAME | Still opens: One item in Review | Code only | App.jsx:210 | App.jsx:211 |
| Addresses | Address /calendar | SAME | Still opens: Calendar | Screen opened | App.jsx:211 | App.jsx:212 |
| Addresses | Address /research | SAME | Still opens: Research | More tools opened | App.jsx:212 | App.jsx:216 |
| Addresses | Address /research/:id | SAME | Still opens: One research report | Code only | App.jsx:213 | App.jsx:217 |
| Addresses | Address /ready | SAME | Still opens: To post | More tools opened | App.jsx:214 | App.jsx:218 |
| Addresses | Address /published | SAME | Still opens: Live files | More tools opened | App.jsx:215 | App.jsx:219 |
| Addresses | Address /published/:id | SAME | Still opens: One live item | Code only | App.jsx:216 | App.jsx:220 |
| Addresses | Address /library | SAME | Still opens: Library | More tools opened | App.jsx:217 | App.jsx:221 |
| Addresses | Address /lessons | SAME | Still opens: Guides & lessons | More tools opened | App.jsx:218 | App.jsx:222 |
| Addresses | Address /leads | SAME | Still opens: Leads | Screen opened | App.jsx:219 | App.jsx:223 |
| Addresses | Address /leads/:id | SAME | Still opens: One lead | Code only | App.jsx:220 | App.jsx:224 |
| Addresses | Address /website | SAME | Still opens: Website checks | More tools opened | App.jsx:221 | App.jsx:225 |
| Addresses | Address /market | SAME | Still opens: Market | More tools opened | App.jsx:222 | App.jsx:226 |
| Addresses | Address /reports | SAME | Still opens: Reports | More tools opened | App.jsx:223 | App.jsx:227 |
| Addresses | Address /team | SAME | Still opens: Automations | More tools opened | App.jsx:224 | App.jsx:228 |
| Addresses | Address /team/:id | SAME | Still opens: One helper | Code only | App.jsx:225 | App.jsx:229 |
| Addresses | Address /settings | SAME | Still opens: Settings | Screen opened | App.jsx:226 | App.jsx:230 |
| Addresses | Unknown address goes to Today | SAME | Same | Code only | App.jsx:331 | App.jsx:335 |
| Sidebar | Today | SAME | Main menu | Screen opened | components/Shell.jsx:20 | components/Shell.jsx:18 |
| Sidebar | AI Team | MOVED | Sidebar or phone More > More tools > Automations | More tools opened | components/Shell.jsx:22 | components/Shell.jsx:30 |
| Sidebar | Review, with a waiting number | SAME | Main menu | Screen opened | components/Shell.jsx:23 | components/Shell.jsx:19 |
| Sidebar | Calendar | SAME | Main menu | Checked: January | components/Shell.jsx:24 | components/Shell.jsx:21 |
| Sidebar | Guides & lessons, with a waiting number | MOVED | Sidebar or phone More > More tools > Guides & lessons | More tools opened | components/Shell.jsx:25 | components/Shell.jsx:27 |
| Sidebar | To post, with a waiting number | MOVED | Sidebar or phone More > More tools > To post (last in the list) | More tools opened | components/Shell.jsx:26 | components/Shell.jsx:33 |
| Sidebar | Live | MOVED | Sidebar or phone More > More tools > Live files | More tools opened | components/Shell.jsx:27 | components/Shell.jsx:32 |
| Sidebar | Leads | SAME | Main menu | Screen opened | components/Shell.jsx:28 | components/Shell.jsx:23 |
| Sidebar | Research | MOVED | Sidebar or phone More > More tools > Research | More tools opened | components/Shell.jsx:29 | components/Shell.jsx:28 |
| Sidebar | Website | MOVED | Sidebar or phone More > More tools > Website checks | More tools opened | components/Shell.jsx:31 | components/Shell.jsx:25 |
| Sidebar | Market | MOVED | Sidebar or phone More > More tools > Market | More tools opened | components/Shell.jsx:34 | components/Shell.jsx:29 |
| Sidebar | Reports | MOVED | Sidebar or phone More > More tools > Reports | More tools opened | components/Shell.jsx:35 | components/Shell.jsx:26 |
| Sidebar | Library | MOVED | Sidebar or phone More > More tools > Library | More tools opened | components/Shell.jsx:36 | components/Shell.jsx:31 |
| Sidebar | Settings | SAME | Main menu | Screen opened | components/Shell.jsx:37 | components/Shell.jsx:24 |
| Sidebar | Group names: Daily, Publishing, Insights, Workspace | RETIRED | Gone. Two groups now: main and More tools. Reason in the code comment | – | components/Shell.jsx:41 | no match in new src for “GROUP_LABEL”<br>components/Shell.jsx:15 |
| Sidebar | “N helpers working now” next to AI Team | RETIRED | Gone from the menu. Automations still shows each helper's state | – | components/Shell.jsx:109 | no match in new src for “working now”<br>pages/Team.jsx:66 |
| Sidebar | Helper faces in the AI Team row | RETIRED | Gone from the menu. Faces are still on the Automations page | – | components/Shell.jsx:173 | components/Agent.jsx:54 (PresenceStack: nothing uses it) |
| Sidebar | Search button (Ctrl K) | SAME | Same place | Screen opened | components/Shell.jsx:136 | components/Shell.jsx:141 |
| Sidebar | Up to date / Updated N min ago | SAME | Same place | Screen opened | components/Shell.jsx:81 | components/Shell.jsx:74 |
| Sidebar | Theme switch: Light, Dark, Auto | SAME | Same place | Screen opened | components/Shell.jsx:184 | components/Shell.jsx:165 |
| Sidebar | Account name and Sign out | SAME | Same place | Screen opened | components/Shell.jsx:192 | components/Shell.jsx:173 |
| Phone bottom bar | Today and Review | SAME | Same place | Code only | components/Shell.jsx:202 | components/Shell.jsx:183 |
| Phone bottom bar | Calendar | MOVED | Phone > More > Calendar. Content took its place | Code only | components/Shell.jsx:202 | components/Shell.jsx:183 |
| Phone bottom bar | Guides | MOVED | Phone > More > More tools > Guides & lessons. Growth took its place | Code only | components/Shell.jsx:202 | components/Shell.jsx:183 |
| Phone bottom bar | More menu with all other pages, account, Sign out | SAME | Same place, two lists now | Code only | components/Shell.jsx:340 | components/Shell.jsx:320 |
| Phone bottom bar | Waiting number on More | IMPROVED | Now counts guides and to-post together; it counted only to-post | Code only | components/Shell.jsx:320 | components/Shell.jsx:302 |
| Phone bottom bar | Coloured icon tiles in More | RETIRED | Retired: decoration | – | components/Shell.jsx:20 | no match in new src for “urgent: true, tile” |
| Search window | Open with Ctrl K, Cmd K or / | SAME | Same | Code only | App.jsx:318 | App.jsx:322 |
| Search window | Go to any page | SAME | Same list, with Content and Growth added | Code only | components/CommandPalette.jsx:57 | components/CommandPalette.jsx:59 |
| Search window | Find blogs and posts | SAME | Same | Code only | components/CommandPalette.jsx:74 | components/CommandPalette.jsx:76 |
| Search window | Make this week's blogs now | MOVED | Renamed “Ask for this week's blogs”. This is now the only place that has it | Code only | components/CommandPalette.jsx:59 | components/CommandPalette.jsx:61 |
| Search window | Use the light look / dark look | SAME | Same | Code only | components/CommandPalette.jsx:60 | components/CommandPalette.jsx:62 |
| Search window | Arrow keys, Enter, Esc and the key hints | SAME | Same | Code only | components/CommandPalette.jsx:185 | components/CommandPalette.jsx:189 |
| Addresses | Links to a part of a page, like /settings#runs | SAME | Same | Code only | pages/Settings.jsx:297 | pages/Settings.jsx:299 |
| Search window (new) | Find live articles that were published outside Studio | ADDED | Search window, type part of the title | Code only | none, it is new | components/CommandPalette.jsx:83 |
| New menu items (new) | Content | ADDED | Main menu and phone bottom bar | Code only | none, it is new | components/Shell.jsx:20 |
| New menu items (new) | Growth | ADDED | Main menu and phone bottom bar | Code only | none, it is new | components/Shell.jsx:22 |
| New menu items (new) | More tools opens and closes, remembers your choice, and shows one waiting number when closed | ADDED | Sidebar | Code only | none, it is new | components/Shell.jsx:153<br>components/Shell.jsx:109 |

## 2. Today

This page was rewritten. The code gives one reason for what left it: “Weekly counts, research, market and storage have their own screens now” (new pages/Overview.jsx:3).

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Today | Date, greeting and search button | SAME | Top of the page | Screen opened | pages/Overview.jsx:102 | pages/Overview.jsx:36 |
| Today | First-visit animation and the red full stop | RETIRED | Gone. Reason in code: “Nothing decorative” | – | pages/Overview.jsx:37 | no match in new src for “dhiti.today.seen”<br>pages/Overview.jsx:2 |
| Today | Big number “N things need you” | RETIRED | Retired: replaced by the list of actions. The number is still in the browser tab title | – | pages/Overview.jsx:275 | no match in new src for “things need”<br>App.jsx:349 |
| Today | “About N minutes” for everything | MOVED | Each action in “Do these first” says its own minutes. No total | Screen opened | pages/Overview.jsx:283 | pages/Overview.jsx:81 |
| Today | One main button that opens the first job | SAME | First button in “Do these first” | Screen opened | pages/Overview.jsx:286 | pages/Overview.jsx:82 |
| Today | Row: blogs to read | SAME | Waiting for your decision, and Do these first | Screen opened | lib/needs.js:28 | pages/Overview.jsx:94<br>lib/lifecycle.js:265 |
| Today | Rows: pictures and reels to check, reels that need your voice | MOVED | Only in “Do these first”, and only if in the top 3. Always in Review > For you | Screen opened | lib/needs.js:31 | lib/lifecycle.js:282<br>pages/Review.jsx:50 |
| Today | Row: LinkedIn posts to OK | MOVED | Today shows it only if in the top 3. Also on the Review page when its list is empty, and on the blog itself | Screen opened | lib/needs.js:34 | lib/lifecycle.js:282<br>pages/Review.jsx:489<br>components/linkedin/PostCard.jsx:283 |
| Today | Row: suggestions from your reviews | MOVED | In “Do these first” only if in the top 3. Otherwise the number on More tools > Guides & lessons | Screen opened | lib/needs.js:36 | lib/lifecycle.js:282<br>components/Shell.jsx:27 |
| Today | Row: Storage is almost full | BACK | Back among the actions on Today | Live, not looked at on its own | lib/needs.js:37 | lib/lifecycle.js:266<br>pages/Published.jsx:62 (061406e)<br>back in 562eb22 |
| Today | Something went wrong: first row, opens the exact problem | SAME | First action in “Do these first” | Screen opened | pages/Overview.jsx:296 | lib/lifecycle.js:257 |
| Today | “You're done for today” | IMPROVED | Says “Nothing needs you right now” and also checks late posts and jobs | Screen opened | pages/Overview.jsx:242 | pages/Overview.jsx:46 |
| Today | Next go-live in words (“Monday's blog goes live at…”) | MOVED | Going out next list | Screen opened | pages/Overview.jsx:31 | pages/Overview.jsx:53 |
| Today | Make this week's blogs now, with “are you sure?” | MOVED | Search window only (search button or Ctrl K) > Ask for this week's blogs. No “are you sure?” | Screen opened | pages/Overview.jsx:245<br>pages/Overview.jsx:252 | components/CommandPalette.jsx:61 |
| Today | “Studio is making new blogs now” after you asked | BACK | Back on Today, as a line for every request that still waits | Live, not looked at on its own | pages/Overview.jsx:243 | no match in new src for “making new blogs now”<br>no match in new src for “kind === "run_weekly"” (061406e)<br>back in 562eb22 |
| Today | Coming up: blogs to the end of next week | IMPROVED | Going out next: the next 5, with channel posts too | Screen opened | pages/Overview.jsx:120 | pages/Overview.jsx:54 |
| Today | Coming up: “x of y approved” | RETIRED | Retired: it counted carousel and reel pieces, and those formats are paused | – | pages/Overview.jsx:506 | no match in new src for “of \$\{kids\.length\} approved\|length\} approved” |
| Today | This week so far: six numbers | MOVED | Sidebar or phone More > More tools > Reports > Weekly or Monthly | Screen opened | pages/Overview.jsx:132 | pages/Reports.jsx:157<br>pages/Overview.jsx:3 |
| Today | AI Team card: open items and who needs attention | MOVED | Sidebar or phone More > More tools > Automations. Today has the new Automatic jobs list | Screen opened | pages/Overview.jsx:482 | pages/Team.jsx:66<br>lib/agents.js:356 (teamSummary: nothing uses it) |
| Today | Latest research card | MOVED | Sidebar or phone More > More tools > Research | Screen opened | pages/Overview.jsx:427 | pages/Research.jsx:145 |
| Today | Market card: number of new opportunities | MOVED | Sidebar or phone More > More tools > Market > Opportunities | Screen opened | pages/Overview.jsx:465 | pages/Market.jsx:304 |
| Today | Market card: suggested competitors waiting for you | MOVED | Sidebar or phone More > More tools > Market > Competitors. The number shows in Automations > Waiting for you, not in the menu | Screen opened | pages/Overview.jsx:466 | pages/Market.jsx:413<br>lib/agents.js:304 |
| Today | Storage meter | MOVED | Settings > Storage and clean-up | Screen opened | pages/Overview.jsx:157 | pages/Settings.jsx:538 |
| Today: weekly scorecard | Approved the first time | BACK | Back: More tools > Reports > How the work went | Checked: the scorecard shows | lib/learning.js:62 | lib/learning.js:101 (scorecardRows: nothing uses it)<br>lib/backend.js:152 (still loaded) (061406e)<br>back in 562eb22 |
| Today: weekly scorecard | Changes asked per piece | BACK | Back: More tools > Reports > How the work went | Checked: the scorecard shows | lib/learning.js:63 | lib/learning.js:101 (scorecardRows: nothing uses it)<br>lib/backend.js:152 (still loaded) (061406e)<br>back in 562eb22 |
| Today: weekly scorecard | Pieces Studio couldn't make | BACK | Back: More tools > Reports > How the work went | Checked: the scorecard shows | lib/learning.js:64 | lib/learning.js:101 (scorecardRows: nothing uses it)<br>lib/backend.js:152 (still loaded) (061406e)<br>back in 562eb22 |
| Today: weekly scorecard | Blogs that went live | MOVED | Reports > This week so far; any month in Reports > Results | Screen opened | lib/learning.js:65 | pages/Reports.jsx:157<br>components/Results.jsx:18 |
| Today: weekly scorecard | Google clicks, last 30 days | MOVED | Growth > Google Search, for 7 days; any month in Reports > Results. The 30-day number is gone | Screen opened | lib/learning.js:67 | pages/Growth.jsx:40<br>components/Results.jsx:20 |
| Today: weekly scorecard | LinkedIn reactions, last 30 days | BACK | Back: More tools > Reports > How the work went | Checked: the scorecard shows | lib/learning.js:68 | lib/learning.js:101 (scorecardRows: nothing uses it) (061406e)<br>back in 562eb22 |
| Today: weekly scorecard | Stock credits used this week | BACK | Back: More tools > Reports > How the work went | Checked: the scorecard shows | lib/learning.js:71 | lib/learning.js:101 (scorecardRows: nothing uses it) (061406e)<br>back in 562eb22 |
| Today: weekly scorecard | Better or worse than last week, small line, tap for the note | BACK | Back: More tools > Reports > How the work went, in words, with the note always shown | Checked: the scorecard shows | pages/Overview.jsx:371 | no match in new src for “score-tile”<br>components/Health.jsx:110 (weekWords: nothing uses it) (061406e)<br>back in 562eb22 |
| Today | See what Studio did lately | SAME | Automatic jobs > History (opens Settings > History) | Screen opened | pages/Overview.jsx:169 | pages/Overview.jsx:144 |
| Today (new) | Do these first: three actions, each with its reason | ADDED | Top of Today | Screen opened | none, it is new | pages/Overview.jsx:40<br>lib/lifecycle.js:255 |
| Today (new) | Late approved posts: how many and why they did not go out | ADDED | Today > Waiting for your decision | Screen opened | none, it is new | pages/Overview.jsx:92 |
| Today (new) | Google clicks and visits, with the change | ADDED | Today > Traffic and leads | Screen opened | none, it is new | pages/Overview.jsx:119 |
| Today (new) | Leads to review, with Sales, meetings | ADDED | Today > Traffic and leads | Screen opened | none, it is new | pages/Overview.jsx:130 |
| Today (new) | Automatic jobs: five jobs, when each last ran | ADDED | Today > Automatic jobs | Screen opened | none, it is new | pages/Overview.jsx:143<br>lib/lifecycle.js:204 |

## 3. Review

Blog, carousel and graphic viewers, fact checks and the file tools did not change at all (same files). Changes are in wording and in a new safety rule.

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Review list | Tabs: For you, In progress, Done, All | SAME | Same place | Screen opened | pages/Review.jsx:47 | pages/Review.jsx:49 |
| Review list | Items grouped by date | SAME | Same | Screen opened | pages/Review.jsx:331 | pages/Review.jsx:339 |
| Review list | Keys: J, K, arrows, A, Shift+A, R, I, U, E, Esc | SAME | Same | Screen opened | pages/Review.jsx:249 | pages/Review.jsx:254 |
| Review list | Phone: swipe to the next item | SAME | Same | Screen opened | pages/Review.jsx:68 | pages/Review.jsx:70 |
| Review list | “3 of 8” counter | SAME | Same | Screen opened | pages/Review.jsx:722 | pages/Review.jsx:737 |
| Review list | Goes to the next item after each decision | SAME | Same | Screen opened | pages/Review.jsx:185 | pages/Review.jsx:187 |
| Review list | Done page with what is left and a next button | IMPROVED | “Nothing left to review” with the real state of the jobs. Shapes gone | Screen opened | pages/Review.jsx:488 | pages/Review.jsx:497 |
| One item | Details panel and item history | SAME | Same | Code only | pages/Review.jsx:595 | pages/Review.jsx:607 |
| One item | Note: numbers in pictures are not checked | SAME | Same | Code only | pages/Review.jsx:716 | pages/Review.jsx:731 |
| One item | Banner when something went wrong, with Try again | SAME | Same | Code only | pages/Review.jsx:700 | pages/Review.jsx:715 |
| One item | Banner “Sent back. Studio is fixing it.” | IMPROVED | Now “Waiting for the fix”, and says if the fix job is not running | Code only | pages/Review.jsx:695 | pages/Review.jsx:710 |
| One item | Paused formats say “paused” | SAME | Same | Code only | pages/Review.jsx:890 | pages/Review.jsx:908 |
| One item | “Goes live Mon 7 Dec, 10:00” | IMPROVED | “Planned for” or “Was planned for” | Code only | pages/Review.jsx:828 | pages/Review.jsx:843 |
| Buttons | Approve | IMPROVED | Same button. Now blocked when the text was made from an older version or the post is already live | Code only | pages/Review.jsx:505 | pages/Review.jsx:517 |
| Buttons | Put it live now | IMPROVED | More menu. Same block as Approve | Code only | pages/Review.jsx:507 | pages/Review.jsx:519 |
| Buttons | Ask for changes | SAME | Same | Code only | pages/Review.jsx:880 | pages/Review.jsx:898 |
| Buttons | Change time | IMPROVED | Same. Hidden in the More menu when the post can't go live | Code only | pages/Review.jsx:867 | pages/Review.jsx:885 |
| Buttons | Edit text | SAME | More menu, or E | Code only | pages/Review.jsx:858 | pages/Review.jsx:876 |
| Buttons | Show my note | SAME | More menu | Code only | pages/Review.jsx:859 | pages/Review.jsx:877 |
| Buttons | Cancel my change request | SAME | More menu | Code only | pages/Review.jsx:861 | pages/Review.jsx:879 |
| Buttons | Download (reel, silent preview) | SAME | More menu | Code only | pages/Review.jsx:863 | pages/Review.jsx:881 |
| Buttons | Add voice, Send voice, Replace the recording | SAME | Same | Code only | pages/Review.jsx:905 | pages/Review.jsx:924 |
| Buttons | I posted it | SAME | Same | Code only | pages/Review.jsx:865 | pages/Review.jsx:883 |
| Buttons | Undo approval / Bring it back | SAME | More menu | Code only | pages/Review.jsx:868 | pages/Review.jsx:886 |
| Buttons | Save a copy and delete files | SAME | More menu | Code only | pages/Review.jsx:869 | pages/Review.jsx:887 |
| Buttons | See it live, Copy link | SAME | Same | Code only | pages/Review.jsx:854 | pages/Review.jsx:872 |
| Buttons | Request indexing in Google | SAME | More menu of a live blog. Open it from Live files; Content has no link to it | Code only | pages/Review.jsx:872 | pages/Review.jsx:890 |
| Buttons | Don't use it | SAME | More menu | Code only | pages/Review.jsx:875 | pages/Review.jsx:893 |
| Buttons | Open the blog (from a picture or reel) | SAME | Same | Code only | pages/Review.jsx:866 | pages/Review.jsx:884 |
| Buttons (new) | Take it back, when a post can't go live | ADDED | Main button of such a post | Code only | none, it is new | pages/Review.jsx:935 |
| Approve window | Pick day and time, green dot on go-live days | SAME | Same | Code only | components/PublishTimePicker.jsx:38 | components/PublishTimePicker.jsx:38 |
| Approve window | Warning when two posts share a day | SAME | Same | Code only | components/ReviewSheets.jsx:98 | components/ReviewSheets.jsx:101 |
| Approve window | Also post on LinkedIn, with the carousel pages | SAME | Same. LinkedIn is not connected, so posts wait | Code only | components/ReviewSheets.jsx:102 | components/ReviewSheets.jsx:105 |
| Approve window | Tick box for facts that are not checked | SAME | Same | Code only | components/ReviewSheets.jsx:140 | components/ReviewSheets.jsx:143 |
| Approve window | “Goes live [date]” line | IMPROVED | Now depends on whether the publisher runs | Code only | components/ReviewSheets.jsx:94 | components/ReviewSheets.jsx:97 |
| Ask for changes window | Note with quick suggestions | SAME | Same | Code only | components/ReviewSheets.jsx:154 | components/ReviewSheets.jsx:157 |
| Ask for changes window | “Sends it back by tomorrow” | IMPROVED | No promise of a day now | Code only | components/ReviewSheets.jsx:175 | no match in new src for “back by tomorrow” |
| I posted it window | Paste the link to the post | SAME | Same | Code only | components/ReviewSheets.jsx:212 | components/ReviewSheets.jsx:216 |
| Blog viewer | Edit title, Google summary and text; unsaved edits are kept | SAME | Same | Code only | components/viewers/BlogViewer.jsx:158 | components/viewers/BlogViewer.jsx:158 |
| Blog viewer | Website checks and “Ask Studio to fix it” | SAME | Same | Code only | components/viewers/BlogViewer.jsx:243 | components/viewers/BlogViewer.jsx:243 |
| Blog viewer | Goes live: change date and time | SAME | Details panel | Code only | components/viewers/BlogViewer.jsx:279 | components/viewers/BlogViewer.jsx:279 |
| Blog viewer | On Google, sources, cover photo, save the cover | SAME | Details panel | Code only | components/viewers/BlogViewer.jsx:302 | components/viewers/BlogViewer.jsx:302 |
| Blog viewer | Before you approve: red flags, quality score, cover choices | SAME | Same | Code only | components/viewers/BeforeApprove.jsx:92 | components/viewers/BeforeApprove.jsx:92 |
| Blog viewer | Before you approve: length, search words, same-topic check | SAME | Same | Code only | components/viewers/BeforeApprove.jsx:105 | components/viewers/BeforeApprove.jsx:105 |
| Blog viewer | Facts with source and exact quote | SAME | Same | Code only | components/viewers/Facts.jsx:122 | components/viewers/Facts.jsx:122 |
| Carousel viewer | Pages with arrows, swipe and page number | SAME | Same (format is paused) | Code only | components/viewers/CarouselViewer.jsx:77 | components/viewers/CarouselViewer.jsx:77 |
| Carousel viewer | Download PDF or slides, copy the caption | SAME | Same | Code only | components/viewers/CarouselViewer.jsx:107 | components/viewers/CarouselViewer.jsx:107 |
| Graphic viewer | Square and wide, downloads, caption | SAME | Same (format is paused) | Code only | components/viewers/GraphicViewer.jsx:30 | components/viewers/GraphicViewer.jsx:30 |
| Reel viewer | Silent preview, script, copy, big text | SAME | Same (format is paused) | Code only | components/viewers/VideoViewer.jsx:218 | components/viewers/VideoViewer.jsx:218 |
| Reel viewer | Add your voice: file, drop or library | SAME | Same | Code only | components/viewers/VideoViewer.jsx:276 | components/viewers/VideoViewer.jsx:276 |
| Reel viewer | “Studio adds it by tomorrow” | IMPROVED | No day promised: “at the next writing run” | Code only | components/viewers/VideoViewer.jsx:239 | components/viewers/VideoViewer.jsx:235 |
| Reel viewer | Scenes, length, stock video list | SAME | Same | Code only | components/viewers/VideoViewer.jsx:353 | components/viewers/VideoViewer.jsx:353 |
| LinkedIn post card | Preview, post text, first comment, checks | SAME | On the blog in Review | Code only | components/linkedin/PostCard.jsx:165 | components/linkedin/PostCard.jsx:166 |
| LinkedIn post card | Choose the format, with the best one marked | SAME | Same | Code only | components/linkedin/PostCard.jsx:340 | components/linkedin/PostCard.jsx:344 |
| LinkedIn post card | Approve, Post now, Don't post, Try again | SAME | Same. Needs LinkedIn to be connected | Code only | components/linkedin/PostCard.jsx:279 | components/linkedin/PostCard.jsx:283 |
| Free up space | Save each file, then delete | SAME | Live files > open a post | Code only | components/RemoveMedia.jsx:57 | components/RemoveMedia.jsx:57 |

## 4. Calendar

This page was rewritten. It showed one week of blog ideas; it now shows a month of everything with a date (new pages/Calendar.jsx:1-3).

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Calendar | Week view, seven columns with cards | RETIRED | Gone. A month grid replaces it. STUDIO-V8.md gives the reason: it “showed one week of planned topics only” | – | pages/Calendar.jsx:80 | no match in new src for “cal-week”<br>pages/Calendar.jsx:99 |
| Calendar | Phone list, one row per day | IMPROVED | Month list; only days that have something | Screen opened | pages/Calendar.jsx:103 | pages/Calendar.jsx:124 |
| Calendar | Previous week, next week | IMPROVED | Previous and next month | Screen opened | pages/Calendar.jsx:57 | pages/Calendar.jsx:85 |
| Calendar | Go to this week | IMPROVED | This month button | Screen opened | pages/Calendar.jsx:62 | pages/Calendar.jsx:83 |
| Calendar | Opens at the week with open work | RETIRED | Retired: the Calendar opens at this month, and late posts are on Today | – | pages/Calendar.jsx:22 | pages/Calendar.jsx:30 |
| Calendar | “N blogs planned · they go live on Mon, Thu” | IMPROVED | Now: went live, planned, past their date. The day names are only in Settings > Each week | Screen opened | pages/Calendar.jsx:51 | pages/Calendar.jsx:75<br>pages/Settings.jsx:374 |
| Calendar | “Go-live day” mark on each go-live day | BACK | Back in the Calendar month; an empty one says “Go-live, free” | Live, not looked at on its own | pages/Calendar.jsx:119 | no match in new src for “Go-live day<”<br>pages/Calendar.jsx:98 (061406e)<br>back in 562eb22 |
| Calendar | “Free” on an empty go-live day | SAME | Desktop grid | Screen opened | pages/Calendar.jsx:142 | pages/Calendar.jsx:111 |
| Calendar | “Free” on the phone | RETIRED | Retired: the phone list shows only days that have something | – | pages/Calendar.jsx:142 | pages/Calendar.jsx:123 |
| Calendar | No date yet | SAME | Under the month | Screen opened | pages/Calendar.jsx:153 | pages/Calendar.jsx:131 |
| Calendar | Next week strip | RETIRED | Retired: the month shows those days | – | pages/Calendar.jsx:161 | no match in new src for “cal-next” |
| Calendar | Empty week: Make this week's blogs now | MOVED | Search window only (search button or Ctrl K) > Ask for this week's blogs | Screen opened | pages/Calendar.jsx:193 | components/CommandPalette.jsx:61 |
| Calendar card | Title opens the blog | SAME | Opens Review if it waits for you, else its Content page | Screen opened | pages/Calendar.jsx:259 | pages/Calendar.jsx:49 |
| Calendar card | Status of each blog | SAME | Coloured dot and word, with a key on top | Screen opened | pages/Calendar.jsx:269 | pages/Calendar.jsx:21 |
| Calendar card | Go-live time | MOVED | Content > open the post; Today > Going out next | Screen opened | pages/Calendar.jsx:270 | pages/Content.jsx:194 |
| Calendar card | Category | MOVED | Content > open the post | Screen opened | pages/Calendar.jsx:243 | pages/Content.jsx:147 |
| Calendar card | “Blog · Carousel · 2 graphics”, “x of y approved” | RETIRED | Retired for the same reason: those formats are paused | – | pages/Calendar.jsx:223 | no match in new src for “pieceWords” |
| Calendar card | Skip this idea: an idea without a blog | MOVED | Content > Ideas > open it > Skip this idea. No “are you sure?” now; a message has Undo, as before | Screen opened | pages/Calendar.jsx:260<br>pages/Calendar.jsx:202 | pages/Content.jsx:198<br>lib/store.jsx:466 |
| Calendar card | Skip an idea that already has a blog | RETIRED | Retired: the blog itself is turned down in Review (“Don't use it”) | – | pages/Calendar.jsx:203 | pages/Content.jsx:198<br>lib/lifecycle.js:108 |
| Calendar card | Skipped ideas shown crossed out in their week | MOVED | Content > Ideas > N skipped ideas | Screen opened | pages/Calendar.jsx:249 | pages/Content.jsx:96 |
| Calendar card | Bring it back | MOVED | Content > Ideas > N skipped ideas > Bring it back | Screen opened | pages/Calendar.jsx:265 | pages/Content.jsx:99 |
| Calendar: new (new) | Past months, with every post that went live | ADDED | Calendar > arrows | Screen opened | none, it is new | pages/Calendar.jsx:2 |
| Calendar: new (new) | Filter: All, Blog posts, Channels | ADDED | Top of Calendar | Screen opened | none, it is new | pages/Calendar.jsx:92 |
| Calendar: new (new) | Posts past their date, in amber | ADDED | Calendar | Screen opened | none, it is new | pages/Calendar.jsx:21 |
| Calendar: new (new) | Channel ideas from the plan, with the brief | ADDED | Calendar > press a channel idea | Screen opened | none, it is new | pages/Calendar.jsx:135 |
| Calendar: new (new) | Full list for a busy day | ADDED | Calendar > N more | Screen opened | none, it is new | pages/Calendar.jsx:115 |

## 5. Guides & lessons, To post, Live

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Guides & lessons | Suggestions from your reviews: Approve or No thanks | SAME | Sidebar or phone More > More tools > Guides & lessons | More tools opened | pages/Lessons.jsx:52 | pages/Lessons.jsx:52 |
| Guides & lessons | Before and after of a guide change, with the reason | SAME | Same | More tools opened | pages/Lessons.jsx:151 | pages/Lessons.jsx:151 |
| Guides & lessons | Lessons Studio follows, with Stop following | SAME | Same | More tools opened | pages/Lessons.jsx:282 | pages/Lessons.jsx:282 |
| Guides & lessons | Earlier changes, lessons not used, Follow again | SAME | Same | More tools opened | pages/Lessons.jsx:283 | pages/Lessons.jsx:283 |
| Guides & lessons | How this works | SAME | Same | More tools opened | pages/Lessons.jsx:121 | pages/Lessons.jsx:121 |
| Guides & lessons | “On Monday” in the approve window | IMPROVED | Says when the writing job really ran | More tools opened | pages/Lessons.jsx:212 | no match in new src for “on Monday, with the new blogs” |
| To post | Post these yourself: Save, Copy text, I posted it | SAME | Sidebar or phone More > More tools > To post | More tools opened | pages/Ready.jsx:71 | pages/Ready.jsx:75 |
| To post | Optional: post by hand | SAME | Same | More tools opened | pages/Ready.jsx:73 | pages/Ready.jsx:77 |
| To post | Waiting for your voice | SAME | Same | More tools opened | pages/Ready.jsx:79 | pages/Ready.jsx:83 |
| To post | Posts by itself on LinkedIn | IMPROVED | Heading now says if LinkedIn really posts | More tools opened | pages/Ready.jsx:80 | pages/Ready.jsx:84 |
| Live | Blogs and social posts that Studio published | SAME | Sidebar or phone More > More tools > Live files. Content > Live lists every live post | More tools opened | pages/Published.jsx:56 | pages/Published.jsx:56 |
| Live | Free up space: biggest files first | SAME | Same button | More tools opened | pages/Published.jsx:57 | pages/Published.jsx:57 |
| Live | Storage warning on this page | SAME | Same | More tools opened | pages/Published.jsx:62 | pages/Published.jsx:62 |
| Live | Open a live post in Studio | SAME | Live files > press a row. Content opens its own page, without this view | More tools opened | pages/Published.jsx:86 | pages/Published.jsx:86 |

## 6. Leads

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Leads list | Status tabs, search, sort | SAME | Same place | Screen opened | pages/Leads.jsx:256 | pages/Leads.jsx:262 |
| Leads list | Filters: service, audience, country, confidence | SAME | Same | Screen opened | pages/Leads.jsx:260 | pages/Leads.jsx:266 |
| Leads list | Export CSV | SAME | Same | Screen opened | pages/Leads.jsx:229 | pages/Leads.jsx:234 |
| Leads list | This week: seven numbers | IMPROVED | A week with nothing is one sentence, with the last active week | Screen opened | pages/Leads.jsx:359 | pages/Leads.jsx:370 |
| One lead | Next step buttons, from Reviewed to Meeting booked | SAME | Same | Code only | pages/Leads.jsx:602 | pages/Leads.jsx:620 |
| One lead | Reason when you dismiss or Sales says no | SAME | Same | Code only | pages/Leads.jsx:925 | pages/Leads.jsx:943 |
| One lead | Fit score in five parts | SAME | Same | Code only | pages/Leads.jsx:642 | pages/Leads.jsx:660 |
| One lead | Warnings, company facts, why they may need Dhiti | SAME | Same | Code only | pages/Leads.jsx:696 | pages/Leads.jsx:714 |
| One lead | Facts found, each with its source | SAME | Same | Code only | pages/Leads.jsx:717 | pages/Leads.jsx:735 |
| One lead | Who to talk to, with delete on request | SAME | Same | Code only | pages/Leads.jsx:771 | pages/Leads.jsx:789 |
| One lead | First message draft, Copy draft | SAME | Same | Code only | pages/Leads.jsx:784 | pages/Leads.jsx:802 |
| One lead | Notes and history | SAME | Same | Code only | pages/Leads.jsx:804 | pages/Leads.jsx:822 |
| One lead | Delete the company; kept for 12 months | IMPROVED | Same. Says a name you typed in a note stays until the company is deleted | Code only | pages/Leads.jsx:815 | pages/Leads.jsx:1016 |
| One lead (new) | Follow up next: list on the Leads page | BLOCKED | Leads, top. Hidden while the list is empty | Code only | none, it is new | pages/Leads.jsx:237<br>components/FollowUps.jsx:15 |
| One lead (new) | Next step, who and date on one lead | BLOCKED | Shows “Follow-ups are not switched on yet”. Off while the table lead_followups is missing | Code only | none, it is new | components/FollowUps.jsx:38<br>lib/backend.js:248<br>lib/backend.js:264 |

## 7. Research, Website, Market

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Research | Summary, four counts and the week switcher | SAME | Sidebar or phone More > More tools > Research | More tools opened | pages/Research.jsx:135 | pages/Research.jsx:145 |
| Research | Blogs planned from this research | SAME | Same. An idea without a blog opens Calendar at this month, not at its own date | More tools opened | pages/Research.jsx:153 | pages/Research.jsx:163 |
| Research | Trends, what buyers struggle with, ideas | SAME | Same | More tools opened | pages/Research.jsx:186 | pages/Research.jsx:196 |
| Research | What others do, sources | SAME | Same | More tools opened | pages/Research.jsx:259 | pages/Research.jsx:269 |
| Research (new) | Warning when the research is old | ADDED | Top of the report | More tools opened | none, it is new | pages/Research.jsx:137 |
| Website | Live now: people, countries, pages, devices, today | SAME | Sidebar or phone More > More tools > Website checks | More tools opened | components/LiveNow.jsx:155 | components/LiveNow.jsx:155 |
| Website | Weekly report with a week picker | SAME | Same | More tools opened | pages/Website.jsx:98 | pages/Website.jsx:101 |
| Website | Main numbers with arrows, other numbers, speed scores | SAME | Same | More tools opened | pages/Website.jsx:219 | pages/Website.jsx:227 |
| Website | Top issues of the week | SAME | Same | More tools opened | pages/Website.jsx:261 | pages/Website.jsx:269 |
| Website | Top pages and searches in Google | SAME | Same. Growth > Look closer has longer lists | More tools opened | pages/Website.jsx:287 | pages/Website.jsx:295 |
| Website | Where visitors come from: countries, channels, pages | IMPROVED | Same lists, with the real dates and a warning when old | More tools opened | pages/Website.jsx:687 | pages/Website.jsx:696<br>pages/Website.jsx:702 |
| Website | Last 8 weeks: clicks, visits, four phone scores | SAME | Same | More tools opened | pages/Website.jsx:747 | pages/Website.jsx:758 |
| Website | Sources, and how to give access | SAME | Same | More tools opened | pages/Website.jsx:409 | pages/Website.jsx:417 |
| Website | Issues: Ask for a fix, Ignore, Reopen, pull request | SAME | Same | More tools opened | pages/Website.jsx:592 | pages/Website.jsx:600 |
| Website | What we cannot measure yet | SAME | Same | More tools opened | pages/Website.jsx:787 | pages/Website.jsx:798 |
| Website (new) | When the check last ran, and a warning when it is late | ADDED | Top of Website checks | More tools opened | none, it is new | pages/Website.jsx:118 |
| Market | This week's brief, with sources and a week picker | IMPROVED | Same, with a warning when old | More tools opened | pages/Market.jsx:184 | pages/Market.jsx:172 |
| Market | Opportunities: use, dismiss, bring back | SAME | Same | More tools opened | pages/Market.jsx:366 | pages/Market.jsx:374 |
| Market | Competitors: watch, reject, stop, bring back | SAME | Same | More tools opened | pages/Market.jsx:528 | pages/Market.jsx:538 |
| Market | Pages of a competitor, last check, errors | SAME | Same | More tools opened | pages/Market.jsx:508 | pages/Market.jsx:518 |
| Market | Changes in the last 30 days, line by line | SAME | Same | More tools opened | pages/Market.jsx:568 | pages/Market.jsx:579 |
| Market | Monthly review with sources | SAME | Same | More tools opened | pages/Market.jsx:614 | pages/Market.jsx:625 |
| Market | “Scout checks its pages every day” | IMPROVED | Shows the rule and the last real check | More tools opened | pages/Market.jsx:420 | pages/Market.jsx:473 |

## 8. Reports, AI Team, Library

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Reports | Tabs: Weekly, Monthly, Results | SAME | Sidebar or phone More > More tools > Reports | More tools opened | pages/Reports.jsx:27 | pages/Reports.jsx:28 |
| Reports | Live numbers of this week | IMPROVED | “This week so far”. A week with nothing is one sentence; Show every number still opens the table | More tools opened | pages/Reports.jsx:157 | pages/Reports.jsx:159<br>pages/Reports.jsx:172<br>pages/Reports.jsx:179 |
| Reports | Weekly digest and monthly report, with older ones | SAME | Same | More tools opened | pages/Reports.jsx:122 | pages/Reports.jsx:122 |
| Reports | Marathi summary | SAME | Same | More tools opened | pages/Reports.jsx:206 | pages/Reports.jsx:214 |
| Reports | Numbers table of a report | SAME | Same | More tools opened | pages/Reports.jsx:215 | pages/Reports.jsx:223 |
| Reports | Results: month by month, blogs to leads | SAME | Same file | More tools opened | components/Results.jsx:88 | components/Results.jsx:88 |
| Reports (new) | Warning when a report is old | ADDED | Under the report title | More tools opened | none, it is new | pages/Reports.jsx:205 |
| AI Team | Nine helpers with faces and states | SAME | Sidebar or phone More > More tools > Automations | More tools opened | pages/Team.jsx:128 | pages/Team.jsx:130 |
| AI Team | Number “Active” | IMPROVED | Now “Ran on time”, from real runs | More tools opened | pages/Team.jsx:84 | pages/Team.jsx:86 |
| AI Team | Number “Need attention” | IMPROVED | Now “Stopped or failed” | More tools opened | pages/Team.jsx:87 | pages/Team.jsx:89 |
| AI Team | Waiting for you, with links | SAME | Same | More tools opened | pages/Team.jsx:118 | pages/Team.jsx:120 |
| AI Team | One helper: facts, cost, last 10 things | SAME | Same | More tools opened | pages/Team.jsx:323 | pages/Team.jsx:327 |
| AI Team | “Next new blogs” date | RETIRED | “Last writing run” instead. Reason in code: never a date for the next run | – | lib/agents.js:110 | no match in new src for “Next new blogs”<br>lib/agents.js:114<br>lib/agents.js:6 |
| AI Team (new) | Approved blogs past their time | ADDED | Automations > Publisher | More tools opened | none, it is new | lib/agents.js:140 |
| Library | Upload photos, videos and voice; drag and drop | SAME | Sidebar or phone More > More tools > Library. Same file | More tools opened | pages/Library.jsx:303 | pages/Library.jsx:303 |
| Library | Type filter and search | SAME | Same | More tools opened | pages/Library.jsx:337 | pages/Library.jsx:337 |
| Library | Open, rename, tag, download, delete | SAME | Same | More tools opened | pages/Library.jsx:109 | pages/Library.jsx:109 |

## 9. Settings, sign-in and safety

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Settings | Each week: how many pieces, go-live days | IMPROVED | Same, and says when writing and publishing last ran | Screen opened | pages/Settings.jsx:341 | pages/Settings.jsx:402 |
| Settings | Paused formats line | SAME | Same | Screen opened | pages/Settings.jsx:366 | pages/Settings.jsx:370 |
| Settings | Who we write for, topics to avoid, notes | SAME | Same | Screen opened | pages/Settings.jsx:408 | pages/Settings.jsx:417 |
| Settings | LinkedIn: connect steps, keys, pause, disconnect | SAME | Same | Screen opened | components/linkedin/Settings.jsx:350 | components/linkedin/Settings.jsx:350 |
| Settings | Storage meter and automatic clean-up switch | IMPROVED | Same, and says when the clean-up last ran | Screen opened | pages/Settings.jsx:530 | pages/Settings.jsx:541<br>pages/Settings.jsx:540 |
| Settings | Our rules | SAME | Same | Screen opened | pages/Settings.jsx:425 | pages/Settings.jsx:434 |
| Settings | Look: Light, Dark, Auto | SAME | Same | Screen opened | pages/Settings.jsx:143 | pages/Settings.jsx:145 |
| Settings | History of runs, with technical details | IMPROVED | Same. A stuck run says “No end recorded”; Claude use shows per run | Screen opened | pages/Settings.jsx:571 | pages/Settings.jsx:580<br>pages/Settings.jsx:626 |
| Settings | Password, extra safety, sign out everywhere | SAME | Settings > Account and security | Screen opened | pages/Settings.jsx:684 | pages/Settings.jsx:698 |
| Settings | Not saved yet bar, Ctrl S | SAME | Same | Screen opened | pages/Settings.jsx:323 | pages/Settings.jsx:327 |
| Sign-in | Password or email code | SAME | Same | Code only | pages/Auth.jsx:276 | pages/Auth.jsx:274 |
| Sign-in | Drifting shapes | RETIRED | Gone. STUDIO-V8.md: “Decoration only” | – | pages/Auth.jsx:218<br>components/Ambient.jsx:15 | no match in new src for “AmbientShapes” |
| Everywhere | “Still there?” after 30 minutes | SAME | Same file | Code only | components/IdleLock.jsx:90 | components/IdleLock.jsx:90 |
| Everywhere | Offline banner | SAME | Same | Code only | components/Shell.jsx:100 | components/Shell.jsx:93 |
| Everywhere | Undo in messages | SAME | Same file | Code only | components/Toast.jsx:119 | components/Toast.jsx:119 |
| Everywhere | Waiting number in the browser tab | SAME | Same | Code only | App.jsx:345 | App.jsx:349 |
| Everywhere | Old fonts and warm colours | RETIRED | One plain font and neutral colours now. STUDIO-V8.md covers the serif font (“Decoration only”). It calls that font unused; the old Today title used it | – | App.jsx:79 | no match in new src for “Fraunces Display” |

## 10. New screens: Content and Growth, and parts that are switched off

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Content (new) | Every post on one list, also those published outside Studio | ADDED | Main menu > Content | Checked: 54 in total | none, it is new | pages/Content.jsx:54<br>lib/lifecycle.js:79 |
| Content (new) | Stages: Ideas, In progress, For you, Scheduled, Live, To improve | ADDED | Top of Content | Checked: 38 live, 13 ideas | none, it is new | lib/lifecycle.js:19 |
| Content (new) | Search and topic filter | ADDED | Content | Screen opened | none, it is new | pages/Content.jsx:64 |
| Content (new) | Shown and clicks for each live post, 7 days | ADDED | Content > Live | Screen opened | none, it is new | pages/Content.jsx:121 |
| Content (new) | What we write about: posts per kind of work | ADDED | Content > Ideas | Screen opened | none, it is new | pages/Content.jsx:272 |
| One post (new) | What to do next, with buttons | ADDED | Content > open a post | Screen opened | none, it is new | pages/Content.jsx:204 |
| One post (new) | Give a late post a new date, or take it back | ADDED | Same page | Screen opened | none, it is new | pages/Content.jsx:182 |
| One post (new) | Path from idea to results | ADDED | Same page | Screen opened | none, it is new | pages/Content.jsx:223<br>lib/lifecycle.js:152 |
| One post (new) | Search and visit numbers of one post | ADDED | Same page | Checked on the BSP post, also after a reload | none, it is new | pages/Content.jsx:239 |
| One post (new) | Brief of a planned post | ADDED | Content > Ideas > open one | Screen opened | none, it is new | pages/Content.jsx:258 |
| One post (new) | Facts, and posts close in topic | ADDED | Same page | Screen opened | none, it is new | pages/Content.jsx:287 |
| One post (new) | Link to the live page | ADDED | Same page | Screen opened | none, it is new | pages/Content.jsx:201 |
| Growth (new) | Google Search, visits, with a chart and the age of the data | ADDED | Main menu > Growth | Checked: January shown as missing | none, it is new | pages/Growth.jsx:40 |
| Growth (new) | Enquiries, with Sales, meetings | ADDED | Growth | Screen opened | none, it is new | pages/Growth.jsx:153 |
| Growth (new) | Monthly search goal | ADDED | Growth. Shows only when a goal is set | Checked: 10,000 and 2,000 | none, it is new | pages/Growth.jsx:117 |
| Growth (new) | Next three to try, and more findings | ADDED | Growth | Screen opened | none, it is new | pages/Growth.jsx:48 |
| Growth (new) | Tables: searches, pages, visits, with a filter | ADDED | Growth > Look closer | Screen opened | none, it is new | pages/Growth.jsx:207 |
| Switched off until the database step (new) | Channel posts: LinkedIn, newsletter, carousel, Instagram | BLOCKED | Content > open a live post > Channels. Says “not switched on yet”. Off while the table channel_posts is missing | Checked: off | none, it is new | components/Channels.jsx:123<br>lib/backend.js:248<br>lib/backend.js:261 |
| Switched off until the database step (new) | Channel posts on Today and in Calendar | BLOCKED | Empty for the same reason | Code only | none, it is new | pages/Overview.jsx:95<br>pages/Calendar.jsx:54 |
| Switched off until the database step (new) | Start a growth test and write the result | BLOCKED | Growth. Says “Saving a test is not switched on yet”; the button is hidden. Off while growth_tests is missing | Code only | none, it is new | pages/Growth.jsx:50<br>pages/Growth.jsx:180<br>lib/backend.js:263 |

## 11. The second update, live, and what is still only on branch studio-v8

The dashboard rows went live with `562eb22`. The engine and database rows are only on `studio-v8`; the live database does not have them (checked).

| Place | Feature | Status | Where it is now | Live check | Evidence before | Evidence now |
| --- | --- | --- | --- | --- | --- | --- |
| Dashboard (new) | Skipped ideas: offers back only ideas that can return | ADDED | Content > Ideas. On 061406e, Bring it back on an idea that has a blog shows it nowhere | Live, not looked at on its own | none, it is new | 562eb22 lib/lifecycle.js:158 |
| Dashboard (new) | Idea page says “Blog writing is not running now” | ADDED | Content > open an idea | Live, not looked at on its own | none, it is new | 562eb22 pages/Content.jsx:198 |
| Dashboard (new) | Went-live date and update date kept apart | ADDED | Content and Calendar; new “Updated” mark | Checked: 29 Dec and 2 Jan; January 1 live, 2 updated, 14 planned | none, it is new | 562eb22 lib/lifecycle.js:82<br>562eb22 pages/Calendar.jsx:21 |
| Dashboard (new) | Website issues say when posts changed after the check | ADDED | Website checks > Issues | Live, not looked at on its own | none, it is new | 562eb22 pages/Website.jsx:540 |
| Dashboard (new) | Link finding names the post, and says how old the files are | ADDED | Growth | Live, not looked at on its own | none, it is new | 562eb22 lib/growth.js:133 |
| Dashboard (new) | Today: everything past the first three actions, with “more” | ADDED | Today > Do these first | Checked: 1 more | before V8 in part | 562eb22 |
| Dashboard (new) | Asking for new blogs always asks “are you sure?”, and has its own button again | ADDED | Content > Ideas, or Search | Live, not looked at on its own | before V8 in part | 562eb22 |
| Engine and database (new) | Database file for channel posts, growth tests, follow-ups | BRANCH-ONLY | Not applied | Not live | none, it is new | branch marketing/supabase/migrations/v8_0_channels_growth_followups.sql:10 |
| Engine and database (new) | Server action that saves channel posts | BRANCH-ONLY | Not deployed | Not live | none, it is new | branch marketing/supabase/functions/engine/index.ts:1459 |
| Engine and database (new) | Check of a channel pack before it is saved | BRANCH-ONLY | Engine command | Not live | none, it is new | branch marketing/engine/src/pack.js:56 |
| Engine and database (new) | Next-job check, and measured Claude use | BRANCH-ONLY | Engine command | Not live | none, it is new | branch marketing/engine/src/nextjob.js:19 |
| Engine and database (new) | Fill up to 90 missing days of search and visit data | BRANCH-ONLY | Site report | Not live | none, it is new | branch marketing/engine/src/site/google.js:14 |

## 12. Code that no screen uses

`teamSummary`, `PresenceStack` and `CalmStatus` are left over from things that were retired on purpose. They do nothing and can
be deleted in a later clean-up. `scorecardRows` and `weekWords` are used again since `562eb22`.

## 13. Where STUDIO-V8.md was wrong or silent

| It says | What the code shows | Evidence |
| --- | --- | --- |
| Growth: page and search data was “shown nowhere” | Not right. Old Website showed top pages, top searches, clicks and visits by day. Only the indexing check was shown nowhere | pages/Website.jsx:307<br>pages/Website.jsx:757 |
| The serif font was “unused” | Not right. The old Today title and page titles used it | pages/Overview.jsx:101<br>App.jsx:79 |
| Channel posts replace To post | Not yet. Channel posts are switched off | components/Channels.jsx:123 |
| Today: “Improve (rewritten)” | Does not say that the scorecard, the total, the storage warning and the “make blogs now” button left Today | pages/Overview.jsx:163<br>lib/lifecycle.js:266 |
| Calendar: “Improve (rewritten)” | Does not say that the go-live day marks, the format counts and the “are you sure?” before a skip are gone | pages/Calendar.jsx:119<br>pages/Calendar.jsx:202 |
| “Every hidden page still opens at its old address” | Right. All 19 addresses are there | App.jsx:209 |
