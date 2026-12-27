# yt-watch-log
A privacy-focused Chromium extension that tracks YouTube viewing locally, reveals watch-time trends, and exports session data. Study Lock blocks Shorts, music, recommendations, and unapproved videos so you can focus on approved channels and eligible lessons.
# YouTube Watch Log (offline)

A private log of your YouTube watching in Brave (or any Chromium browser). It records **what** you watch,
**when it started and stopped**, **which tab**, whether it was **playing or paused**, and whether you were
actually looking at it. Charts, categories by channel, and CSV export. Nothing ever leaves your computer.

## Install in Brave (1 minute)
1. Open `brave://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and choose this folder (the one containing `manifest.json`)
4. Click the puzzle-piece icon and **pin** "YouTube Watch Log"

YouTube tabs that are already open are picked up automatically. Click the icon for today's summary,
**Open dashboard** for everything else.

## The dashboard (six pages, light or dark)
- **Today**: total playing time, *watching* vs *playing in the background* vs *paused*, a bar graph by category, what you
  watched (click any category chip to change it), and a timeline of the day (red = tracking was not running).
- **Trends**: any period; bar graph by category, each day stacked by category, top channels and videos, when you watch.
- **Insights**: the extra graphs, kept off the other pages: how you watch day by day (watching / background / paused),
  your hours, your weekdays, category mix over time, session lengths, after-bedtime viewing, days within goal.
- **Categories**: your categories (with editable keywords), automatic sorting, "Check and fix", and pinning channels.
- **Log**: every session, searchable, with the category of each video one click away.
- **Settings**: theme, pause tracking, daily goal, bedtime hours, backup/restore, delete data, and the tracking log.

**Dark mode:** System (default), Light or Dark. Use the sun/moon button at the top or Settings -> Appearance.

## How videos are sorted into categories
Your choices always win: **the video you set > its channel > automatic > uncategorized**.

Automatic sorting is offline and adds up several signals: weighted keywords in the title, channel name and description;
YouTube's own category (Education, Music, Gaming ...) when the page shows it for that exact video; and a small learner that is
trained **only on videos and channels you sorted yourself**. A keyword you keep correcting loses weight. It is allowed to say
"not sure": those videos wait in **Categories -> Check and fix** instead of being sorted wrongly. Confirming or changing one
teaches it. "How sure it must be" (Careful / Balanced / Eager) trades coverage for accuracy. Categories -> Automatic sorting
shows how accurate it would have been on *your own* sorted videos.

On the 120-video hand-labelled set in `tests/corpus.mjs` the Careful level was right on about 97% of its automatic picks while
sorting about 95% of the clear-cut videos. I wrote that set myself, so treat it as a sanity check; the self-test in the app,
on your own videos, is the honest number.

## What is counted
| Situation | How it is recorded |
|---|---|
| Playing, tab in front, window focused | **Watching** |
| Playing, another tab in front / another window focused / window minimised or covered / picture-in-picture | **Playing in background** |
| Paused, tab in front or not | **Paused (still open)**, kept separate and never added to playing time |
| Buffering, ended, ads | Own states. Ads count as playing but are shown separately |
| Two tabs playing at once | Each tab is recorded; "All tabs together" removes the overlap |
| Playback speed | "Lecture time at your speed" = playing time x speed |
| Computer asleep / browser frozen | Not counted. Shown as a red gap |
| Tracking paused by you | Not counted. Shown as a gap |
| Midnight | Sessions are split at local midnight in every chart and CSV |

Also handled: Shorts, live streams, miniplayer, fullscreen, muted, tab dragged between windows, tab closed,
browser crash, extension reload, Brave sleeping tabs, system idle/lock, clock changes, YouTube Music (optional).

## CSV export
Trends or Log -> pick *Sessions*, *Categories, channels and videos*, *Daily summary*, *Category by day*,
*Raw segments* or *Integrity log* -> **Download CSV** for the selected period (Today has **Export day**).
Files open correctly in Excel (UTF-8, Hindi titles included).

## Honest limits
- It sees only YouTube **in this browser on this computer** (not your phone, TV, or other browsers).
- "Window focused" comes from the browser. A window that is visible but not focused counts as *background*.
- YouTube's own category is only used when the page exposes it for the video you are watching; if it does not, sorting relies on
  title, channel, description and your own choices.
- Private windows are ignored (and the extension is off there unless you allow it).
- If YouTube redesigns its page, titles/channels may go blank until the selectors at the top of `src/content.js` are
  updated; time tracking itself keeps working because it reads the video player state.
- After a crash or sleep, the end time is the last confirmed moment (at most about 30 seconds early).

## Tests
`node --test tests/*.test.mjs` (no dependencies). Covers the tracking engine (35 scenarios plus a randomized stress test of
1,150 random histories), midnight splitting, the categoriser (accuracy set, learning, corrections, speed), CSV safety and backup validation.

## Typeface
Schibsted Grotesk, bundled in `src/fonts` under the SIL Open Font License (see `LICENSE.txt` there). Nothing is downloaded.

## Video lookup (optional, off by default)
Categories -> Automatic sorting -> "Look up video details from YouTube". It reads YouTube's official category and the
uploader's tags, either from the public watch page (no key) or with your own YouTube Data API key. Only video IDs are sent,
only to youtube.com / googleapis.com, without cookies. The watch-page route is unofficial and may stop working if YouTube
changes its page; the API key route is the official one. The key stays in this browser and is left out of backups.

## Study lock
Dashboard -> Lock. While it runs, only approved channels (and, if you allow it, videos YouTube itself lists as Education or
Science whose title reads like a lesson) can play. Shorts, Music, the home feed, recommendations and previews are blocked,
tracking cannot be paused and history cannot be deleted. It cannot be changed or ended before it expires, except with the
partner code if one was set. **Test with 1 day first.** The extension asks youtube.com about each video you open.
It cannot stop its own removal: see `hard-to-remove/README.md`.
