# YouTube Watch Log

A privacy-focused Chromium extension that tracks YouTube viewing locally, reveals watch-time trends, and exports session data. Study Lock blocks Shorts, music, recommendations, and unapproved videos so you can focus on approved channels and eligible lessons.

## YouTube Watch Log (Offline)

A private log of your YouTube watching in any supported Chromium-based browser. It records **what** you watch, **when it started and stopped**, **which tab**, whether it was **playing or paused**, and whether you were actually looking at it.

Includes charts, channel categories, and CSV export. Nothing ever leaves your computer unless you explicitly enable optional video lookup.

## Browser compatibility

Designed for Chromium-based desktop browsers, including:

- Google Chrome
- Microsoft Edge
- Brave
- Opera
- Opera GX
- Vivaldi
- Chromium
- Arc (Chromium-based versions)
- Other Chromium-based browsers supporting Manifest V3 extensions

**Note:** Browser-specific features and extension permissions may vary. The extension uses Chromium extension APIs and is not designed for Firefox or Safari.

## Installation (1 minute)

Works through the standard unpacked-extension installation supported by Chromium browsers.

1. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
   - Opera: `opera://extensions`
   - Vivaldi: `vivaldi://extensions`
   - Chromium: `chrome://extensions`
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the `yt-watch-log` folder containing `manifest.json`.
5. Pin **YouTube Watch Log** to your browser toolbar.

## For other Chromium browsers, open the browser's  ## Extensions settings and enable Developer mode.

YouTube tabs that are already open are picked up automatically. Click the extension icon for today's summary and select **Open dashboard** for everything else.

## The dashboard (six pages, light or dark)

- **Today:** Total playing time, watching vs playing in the background vs paused, category bar graph, watched videos, and daily timeline (red = tracking was not running).
- **Trends:** Any period; category graph, daily category breakdown, top channels and videos, and viewing patterns.
- **Insights:** Daily viewing behaviour, hours, weekdays, category mix, session lengths, after-bedtime viewing, and days within goal.
- **Categories:** Editable keywords, automatic sorting, Check and Fix, and channel pinning.
- **Log:** Every session, searchable, with editable video categories.
- **Settings:** Theme, pause tracking, daily goal, bedtime hours, backup/restore, delete data, and tracking log.

**Dark mode:** System (default), Light or Dark. Use the sun/moon button or Settings → Appearance.

## How videos are sorted into categories

Your choices always win:

**Video override → Channel override → Automatic → Uncategorized**

Automatic sorting works offline and combines:
- Weighted keywords in titles, channel names and descriptions.
- YouTube's own category (Education, Music, Gaming, etc.) when available.
- A small learner trained exclusively on videos and channels you manually categorised.

Uncertain videos wait in **Categories → Check and Fix** rather than being incorrectly classified.

The Careful / Balanced / Eager setting controls classification confidence.

On the 120-video hand-labelled set in `tests/corpus.mjs`, Careful achieved approximately 97% accuracy on automatic picks while classifying approximately 95% of clear-cut videos. This is a self-created test set, not an independent benchmark.

## What is counted

| Situation | Recording |
|---|---|
| Playing, tab in front, window focused | Watching |
| Playing in another tab/window or minimised | Playing in background |
| Paused | Paused (still open) |
| Buffering, ended, ads | Separate states |
| Two tabs playing simultaneously | Each tab recorded; overlap removed in combined totals |
| Playback speed | Lecture time at your speed |
| Computer asleep or browser frozen | Not counted |
| Tracking manually paused | Not counted |
| Midnight | Sessions split at local midnight |

Also handles Shorts, live streams, miniplayer, fullscreen, muted playback, tabs moved between windows, tab closure, browser crashes, extension reloads, sleeping tabs, system idle/lock, clock changes, and optional YouTube Music tracking.

## CSV export

Trends or Log → Select:
- Sessions
- Categories, channels and videos
- Daily summary
- Category by day
- Raw segments
- Integrity log

Select a period and click **Download CSV**.

Today also supports **Export day**.

Exports use UTF-8 and support Hindi titles.

## Privacy

- All viewing history is stored locally.
- No analytics or tracking servers.
- No account registration.
- No cloud synchronisation.
- No automatic data uploads.
- Backups remain under your control.

Optional video lookup is disabled by default.

## Honest limits

- Tracks only YouTube activity in this browser on this computer.
- Does not synchronise history across browsers or devices.
- Window focus comes from the browser.
- YouTube's own category is only available when exposed for a video.
- Private/incognito/InPrivate windows are ignored by default.
- Browser-specific permission restrictions may affect some functionality.
- YouTube redesigns may require updating selectors in `src/content.js`.
- After a crash or sleep, the recorded end time is the last confirmed moment (up to approximately 30 seconds early).

## Tests

Run:

`node --test tests/*.test.mjs`

No dependencies required.

Covers tracking engine scenarios, randomized stress testing, midnight splitting, categorisation accuracy, learning, corrections, performance, CSV safety, and backup validation.

## Typeface

Schibsted Grotesk, bundled in `src/fonts` under the SIL Open Font License. Nothing is downloaded.

## Video lookup (optional, disabled by default)

Categories → Automatic sorting → Look up video details from YouTube.

Uses YouTube's public watch page or your own YouTube Data API key to retrieve category and uploader tags.

Only video IDs are sent to YouTube or Google APIs. The API key stays in the browser and is excluded from backups.

## Study Lock

Dashboard → Lock.

While active:
- Only approved channels and eligible lessons can play.
- Shorts, Music, home feed, recommendations and previews are blocked.
- Tracking cannot be paused.
- History cannot be deleted.
- The lock cannot be changed or ended before expiry, except using a configured partner code.

Test with one day first.

The extension requests information from YouTube to evaluate each video. It cannot prevent its own removal. See `hard-to-remove/README.md`.

## Compatibility note

YouTube Watch Log uses Chromium extension APIs and is intended for Chromium-based desktop browsers that support the required Manifest V3 APIs.

Some browser-specific behaviours may differ. Chrome, Edge, Brave, Opera, Vivaldi and Chromium are supported targets, subject to API and permission compatibility.
