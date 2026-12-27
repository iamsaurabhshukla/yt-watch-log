# YouTube Watch Log (offline)

A private log of your YouTube watching in Brave (or any Chromium browser). It records **what** you watch, **when it started and stopped**, **which tab**, whether it was **playing or paused**, and whether you were actually looking at it. Charts, categories by channel, and CSV export. Nothing ever leaves your computer.

## Install in Browser (1 minute)

1. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Brave: `brave://extensions`
   - Edge: `edge://extensions`
   - Vivaldi: `vivaldi://extensions`
   - Opera: `opera://extensions`
   - Chromium: `chrome://extensions`

2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and choose this folder (the one containing `manifest.json`)
4. Click the puzzle-piece icon and **pin** "YouTube Watch Log"

## For any other Chromium-based browser ** go to extensions ** and there follow the rest of the settings. 
YouTube tabs that are already open are picked up automatically. Click the icon for today's summary, **Open dashboard** for everything else.

## The dashboard (seven pages, light or dark)

- **Today**: total playing time, *watching* vs *playing in the background* vs *paused*, a bar graph by category, what you watched, and a timeline of the day.
- **Trends**: any period; bar graph by category, each day stacked by category, top channels and videos, when you watch.
- **Insights**: how you watch day by day, your hours, weekdays, category mix over time, session lengths, after-bedtime viewing, and days within goal.
- **Categories**: your categories, editable keywords, automatic sorting, "Check and fix", and channel management.
- **Study Lock**: restricts YouTube to approved study channels and blocks Shorts, Music, recommendations, and other distractions.
- **Log**: every session, searchable, with the category of each video one click away.
- **Settings**: theme, pause tracking, daily goal, bedtime hours, backup/restore, delete data, and tracking log.

**Dark mode:** System (default), Light or Dark. Use the sun/moon button at the top or Settings -> Appearance.

## How videos are sorted into categories

Your choices always win: **the video you set > its channel > automatic > uncategorized**.

Automatic sorting is offline and combines weighted keywords in the title, channel name and description; YouTube's own category when available; and a small learner trained only on videos and channels you sorted yourself.

A keyword you repeatedly correct loses weight. Uncertain videos wait in **Categories -> Check and fix** instead of being sorted incorrectly. Confirming or changing one teaches the classifier. Careful / Balanced / Eager settings trade coverage for accuracy.

## What is counted

| Situation | How it is recorded |
|---|---|
| Playing, tab in front, window focused | **Watching** |
| Playing in another tab or unfocused window | **Playing in background** |
| Paused | **Paused (still open)**, not added to playing time |
| Buffering, ended, ads | Separate states. Ads count as playing but are shown separately |
| Two tabs playing at once | Each tab is recorded; "All tabs together" removes overlap |
| Playback speed | "Lecture time at your speed" = playing time x speed |
| Computer asleep / browser frozen | Not counted. Shown as a gap |
| Tracking paused by you | Not counted. Shown as a gap |
| Midnight | Sessions are split at local midnight in charts and CSV |

Also handled: Shorts, live streams, miniplayer, fullscreen, muted playback, tab movement, browser crashes, extension reloads, sleeping tabs, system idle/lock, clock changes, and YouTube Music.

## CSV export

Trends or Log -> pick *Sessions*, *Categories, channels and videos*, *Daily summary*, *Category by day*, *Raw segments* or *Integrity log* -> **Download CSV**.

Today also has **Export day**. Files support UTF-8 and Hindi titles.

## Honest limits

- It sees only YouTube **in this browser on this computer**.
- Window focus is determined by the browser, not actual eye tracking.
- YouTube's category is used only when available.
- Private windows are ignored unless extension access is explicitly enabled.
- YouTube redesigns may affect title and channel detection.
- After crashes or sleep, session end times use the last confirmed playback state.

## Tests

Run:

`node --test tests/*.test.mjs`

No external dependencies required.

## Typeface

Schibsted Grotesk, bundled in `src/fonts` under the SIL Open Font License.

## Video lookup (optional, off by default)

Categories -> Automatic sorting -> "Look up video details from YouTube".

Retrieves YouTube's official category and uploader tags using the public watch page or your own YouTube Data API key. Requests do not include cookies. API keys remain locally stored and are excluded from backups.

## Study Lock

Dashboard -> Lock.

While active, only approved channels and eligible verified educational videos can play. Shorts, YouTube Music, the home feed, recommendations and previews are blocked. Tracking cannot be paused and history cannot be deleted through the extension.

Supports timed locks and an optional partner code.

**Test with 1 day first.** Study Lock requires YouTube metadata verification and cannot prevent its own removal. See `hard-to-remove/README.md`.

# Making the lock hard to get around (Windows)

No extension can prevent its own removal without administrator-enforced browser policies.

1. A trusted person creates an ADMINISTRATOR account and keeps its password. You use a STANDARD account.
2. Import `1-close-private-windows.reg`. Check `brave://policy` after restarting Brave.
3. For stronger removal protection, publish the extension on the Chrome Web Store as "Unlisted", put its ID into `2-force-install-from-web-store.reg`, and have the trusted person import it.
4. Remove the unpacked copy, restore your backup into the store-installed version, and restart Study Lock.
5. Other browsers and phones must be restricted separately.

`9-undo.reg` reverses the registry changes.