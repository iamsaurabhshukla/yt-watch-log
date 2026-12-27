YouTube Watch Log (Offline)

A privacy-focused YouTube watch-time tracker and study-lock extension for Chromium-based browsers.

Track what you watch, how long you watch it, which channels you spend time on, and whether videos are playing in the foreground or background. Analyse your habits through detailed charts, automatically categorise videos, and export your complete viewing records.

Study Lock adds an optional restriction mode that blocks Shorts, YouTube Music, recommendations, and unapproved videos to help you stay focused.

- Version: 1.0.0
- Platform: Chromium-based browsers
- Extension standard: Manifest V3
- Minimum Chrome version: 116
- Storage: Local browser profile
- Dependencies: None

---

Features

1. Detailed YouTube activity tracking

Records:

- Video title, channel, and video ID.
- Playback start and end times.
- Playing, paused, buffering, and ended states.
- Foreground and background playback.
- Active browser tab and window.
- Browser window focus and minimised state.
- Picture-in-picture and miniplayer.
- Playback speed and fullscreen state.
- Muted and audible states.
- Advertisements and live streams.
- YouTube Shorts.
- System idle and locked periods.
- Tracking interruptions, browser restarts, and recovery events.

Tracking is based on actual playback-state changes rather than simply measuring how long a YouTube tab remains open.

2. Seven-page analytics dashboard

Page| Features
Today| Daily viewing summary, category breakdown, video history, timeline, goals
Trends| Historical activity, daily comparisons, top channels and videos
Insights| Viewing habits, session lengths, hourly and weekday analysis
Categories| Automatic classification, manual categorisation, channel management
Lock| Study Lock configuration and management
Log| Searchable viewing-session history
Settings| Tracking, appearance, goals, backups, restoration and data management

3. Automatic video categorisation

Automatically organises videos into categories using:

- Weighted keywords in video titles.
- Channel names and descriptions.
- YouTube's official video category, when available.
- Video tags and metadata when optional lookup is enabled.
- A learning mechanism based on your own manual categorisation.

Available confidence levels:

- Careful: Prioritises accuracy and leaves uncertain videos for review.
- Balanced: Balances accuracy and coverage.
- Eager: Attempts to categorise more videos.

Your manual decisions always take priority:

"Video override > Channel category > Automatic category > Uncategorized"

You can edit category names, colours and keywords, create new categories, assign channels, and individually override video categories.

Check and fix identifies uncertain classifications. Confirming or correcting a suggestion helps the classifier learn your preferences.

The Categories page also evaluates automatic sorting against your own manually categorised videos.

4. Study Lock

Study Lock is designed to reduce distractions and restrict YouTube playback to approved educational content.

While enabled:

- Only approved study channels can play by default.
- Shorts are blocked.
- YouTube Music is blocked.
- The YouTube home feed is hidden.
- Recommendations and related videos are hidden.
- Video previews and end-screen suggestions are hidden.
- Unapproved videos are prevented from playing.
- Tracking cannot be paused.
- Viewing history cannot be deleted.

Approved channels

Select channels from your existing viewing history or add additional channels using their YouTube "@handle".

Channel handles and channel IDs are used for identification rather than relying only on channel names.

Smart educational video allowance

Optionally allow educational videos from other channels when:

1. YouTube identifies the video as "Education" or "Science & Technology".
2. The available title and metadata contain educational signals.
3. The title does not match the built-in distraction filters.

Videos that cannot be verified are blocked.

Lock duration

Available durations:

- 1 day
- 7 days
- 30 days
- 90 days
- 365 days

Partner code

You can configure an optional partner code. A trusted person holding this code can add an approved channel or end the lock.

Without a partner code, the lock remains active until its expiration date.

Changes to ordinary categories and keywords do not override the Study Lock rules.

«Important: Study Lock is a commitment mechanism, not a tamper-proof security system. A user with sufficient control over the browser or operating system can remove the extension, change browser profiles, or use another browser or device. See "hard-to-remove/README.md" (hard-to-remove/README.md) for additional Windows administrator-policy options.»

---

Installation

The extension targets Chromium browsers supporting Manifest V3 and the required extension APIs.

Examples include:

- Google Chrome
- Brave
- Microsoft Edge
- Vivaldi
- Opera
- Chromium and compatible Chromium-based browsers

The manifest declares Chrome 116 as its minimum Chrome version. Compatibility with individual Chromium forks is not guaranteed.

Step 1: Download and extract

Download the project ZIP from the GitHub repository or release assets.

Extract the ZIP archive.

You should have a folder resembling:

yt-watch-log/
├── manifest.json
├── package.json
├── README.md
├── SECURITY.md
├── icons/
└── src/

Do not select the ZIP file itself or the "src" directory during installation.

Step 2: Open your browser's extension manager

Browser| Extension management page
Chrome| "chrome://extensions"
Brave| "brave://extensions"
Microsoft Edge| "edge://extensions"
Vivaldi| "vivaldi://extensions"
Opera| "opera://extensions"
Chromium| "chrome://extensions"

For other Chromium browsers, open their extension-management page.

Step 3: Enable Developer mode

Enable Developer mode on the extensions page.

Step 4: Load the extension

1. Click Load unpacked.
2. Navigate to the extracted project folder.
3. Select the "yt-watch-log" folder containing "manifest.json".
4. Confirm the selection.

Step 5: Pin the extension

Open the browser's Extensions menu and pin YouTube Watch Log to the toolbar.

Installation is complete.

YouTube tabs that are already open are normally detected automatically. Refresh them if tracking does not start.

---

Getting started

1. Open YouTube in your browser.
2. Start watching a video.
3. Click the YouTube Watch Log toolbar icon.
4. View your daily summary.
5. Select Open dashboard for detailed analytics.

Tracking starts automatically.

You can pause or resume tracking using the switch in the popup or dashboard.

The toolbar badge can also display today's total playing time.

Default settings

Setting| Default
Tracking| Enabled
Automatic categorisation| Enabled
Classification confidence| Careful
YouTube Music tracking| Enabled
Video lookup| Disabled
Daily goal| Disabled
Theme| System
Bedtime start| 23:00
Bedtime end| 05:00
Week starts| Monday

---

Understanding recorded time

The extension distinguishes actual playback from simply having a video open.

Situation| Recorded as
Video playing in the foreground, focused window| Watching
Video playing in another tab| Playing in background
Video playing in an unfocused window| Playing in background
Video playing in a minimised or covered window| Playing in background
Picture-in-picture playback| Playing in background
Video paused but still open| Paused
Video buffering| Buffering
Video ended| Ended
Advertisement playing| Playing, separately identified as an ad

Important calculations

Playing time

Actual wall-clock time during which a video is playing. Advertisement playback is included.

Lecture time at your speed

Playback time adjusted for playback speed, excluding advertisements.

For example:

60 minutes of normal playback at 2x speed
= 120 minutes of media time

All-tabs-together time

When multiple tabs play simultaneously, their individual playing times are recorded separately. The all-tabs figure removes overlapping intervals.

Watching versus background

Watching requires the video tab to be in the foreground of a focused, visible browser window.

Playback outside those conditions is classified as background playback.

Playing while away

Playback during system idle or locked periods is separately identified. It still contributes to playing time.

Midnight handling

Sessions are split at local midnight for daily charts and CSV exports.

Interruption handling

The tracking engine accounts for:

- Browser shutdowns and restarts.
- Extension reloads.
- Computer sleep and suspend.
- Unresponsive tabs.
- Browser-frozen periods.
- Tab navigation and closure.
- Browser sleeping or discarded tabs.
- Changes in window focus and tab position.
- System clock changes.

When the extension cannot observe playback, it records an integrity event rather than inventing viewing time. Recovered session end times are based on the last confirmed state.

---

Categories and automatic sorting

The extension includes starter categories:

- Study
- Entertainment
- Music
- Gaming
- News
- Sports
- Tech
- Health & Fitness
- Food

The first six are enabled by default. Additional starter categories can be added from the dashboard.

Manual categorisation

You can:

- Assign a category to an individual video.
- Assign a category to an entire channel.
- Change or remove existing assignments.
- Create custom categories.
- Modify keywords and colours.

A manually assigned video category takes precedence over its channel's category.

Automatic learning

The classifier learns from videos and channels that you categorise yourself.

It also reduces the influence of keywords that repeatedly lead to incorrect classifications.

When confidence is insufficient, it can abstain instead of guessing. Those videos appear in Check and fix for manual review.

Classification evaluation

The repository contains a hand-labelled test corpus and automated classifier tests.

These are internal development checks, not independent accuracy benchmarks. Actual results depend on your viewing history, channel selection, metadata availability and classification settings.

---

CSV export

Export viewing statistics from Today, Trends, and Log.

Available datasets:

Dataset| Contents
Sessions| Session start/end, video, channel, category and playback time
Categories, channels and videos| Viewing totals grouped by category, channel and video
Daily summary| Daily totals and category breakdown
Category by day| Category-level daily viewing totals
Raw segments| Detailed playback-state records
Integrity log| Tracking interruptions, gaps and recovery events

The Today page includes Export day.

CSV files use UTF-8 encoding with a BOM for compatibility with Excel and other spreadsheet applications. Hindi titles and other Unicode text are supported.

CSV export also sanitises potentially dangerous spreadsheet formula prefixes.

---

Backup and restore

Your viewing records and category settings can be backed up locally.

Navigate to:

Dashboard → Settings → Your data

Download backup

Creates a JSON backup containing:

- Playback segments.
- Video metadata.
- Tracking integrity events.
- Category definitions.
- Category keywords and assignments.
- Other supported settings.

Restore backup

Select a previously generated backup file.

Restoration validates imported records and adds them to the existing local database. You can optionally restore the categories and settings as well.

For security:

- Invalid records are discarded.
- Unknown fields are removed.
- Imported backups cannot enable network lookup.
- API keys are excluded from backups.
- Study Lock state is not included in backups.

Delete data

Settings provide options to delete records older than:

- 30 days.
- 90 days.
- 365 days.

You can also delete everything.

Deleting everything clears recorded time segments, video metadata and integrity events. Your category configuration and other settings are retained.

---

Privacy and security

Privacy is a core design principle.

Local-first storage

The extension stores information in:

- IndexedDB: Playback segments, video metadata and integrity events.
- chrome.storage.local: Settings, tracking state and Study Lock configuration.

Data remains in the browser's local extension storage. There are no user accounts, cloud databases, advertising analytics or external tracking services.

What is collected

The extension stores information necessary for viewing-time analysis:

- YouTube video IDs.
- Video titles.
- Channel names and channel identifiers.
- YouTube category when available.
- Up to 500 characters of video description.
- Playback state and timestamps.
- Tab and window identifiers.
- Focus, visibility and idle-state information.
- Playback speed and other player-state information.

Video tags and additional metadata may be collected when optional video lookup is enabled.

What is not collected

The extension does not collect:

- YouTube passwords.
- Cookies.
- Comments.
- Search queries.
- YouTube account credentials.
- General browsing history.
- Content from unrelated websites.

Network activity

Network requests are disabled by default.

There are two separate features that can use the network.

1. Optional video lookup

Categories → Automatic sorting → Look up video details from YouTube.

When enabled, the extension can retrieve official categories and uploader tags to improve classification.

Two methods are available:

- Without an API key: Reads public YouTube watch-page data. This method is unofficial and may stop working if YouTube changes its page.
- With a YouTube Data API key: Uses Google's official YouTube Data API.

Requests do not include browser cookies.

Your API key is stored locally and excluded from backups.

2. Study Lock

While Study Lock is active, the extension queries YouTube's public watch-page data to verify videos, even when optional video lookup is disabled.

The request identifies the video being checked and does not include your browser cookies.

Security protections

The project includes:

- Strict extension-page Content Security Policy.
- No remotely hosted executable code.
- No "eval()" or inline scripts.
- Text-safe DOM insertion for video metadata.
- Message validation between the extension and YouTube pages.
- Validation of imported backup data.
- CSV formula-injection protection.
- Crash-safe storage with stable record identifiers.
- Integrity logging for periods when tracking cannot observe playback.

---

Permissions

The extension requests the following permissions:

Permission| Purpose
"storage"| Store settings, lock configuration and tracker state
"alarms"| Periodic tracking checks and synchronisation
"idle"| Detect system idle and locked states
"unlimitedStorage"| Support larger local viewing databases
"scripting"| Inject required scripts into eligible YouTube tabs

Website access

The manifest restricts website access to:

https://www.youtube.com/*
https://m.youtube.com/*
https://music.youtube.com/*
https://www.youtube-nocookie.com/*

The extension does not request unrestricted access to all websites.

It does not request the "cookies", "history", "downloads" or "webRequest" permissions.

---

Limitations

The following limitations are intentional and important:

1. Browser-specific tracking: Only activity in the browser profile where the extension is installed is recorded. Other browsers, mobile devices and televisions are not covered.
2. No eye tracking: Watching time is inferred from browser focus and visibility. The extension cannot determine whether you are physically looking at the screen.
3. YouTube changes: YouTube can change its page structure. Titles, channel information and metadata may temporarily stop being detected until the relevant selectors are updated.
4. Category availability: YouTube's official category is not always exposed. Automatic classification may have less information as a result.
5. Private browsing: Incognito tabs are ignored.
6. Sleep and crashes: The extension cannot observe the computer while it is asleep or the browser is frozen. Such periods are marked as tracking gaps.
7. Study Lock enforcement: Study Lock only operates where the extension is installed and active. It cannot prevent extension removal or usage of another browser or device.
8. Smart educational allowance: Educational-video detection depends on YouTube exposing the required metadata. When verification fails, an unapproved video can remain blocked.

The extension is intended to provide accurate local analytics and additional friction against distracting YouTube content, not to provide device-wide monitoring or enforcement.

---

Development and testing

The project has no external JavaScript dependencies and does not require a build process.

Requirements

- Chromium browser supporting Manifest V3.
- Chrome 116 or later, as declared by the manifest.
- Node.js with support for the built-in test runner (Node.js 18+ recommended).

Run tests

From the repository root:

node --test tests/*.test.mjs

The test suite covers:

- Playback tracking state transitions.
- Foreground/background classification.
- Midnight splitting.
- Multiple overlapping tabs.
- Browser crashes and recovery.
- Sleep and tracking gaps.
- System idle and locked states.
- Classification accuracy and learning.
- Study Lock rules and partner-code verification.
- YouTube metadata lookup.
- Backup validation.
- CSV generation and formula-injection protection.
- Randomised tracking-state stress tests.

Evaluate the classifier

node tests/evaluate.mjs

Print detailed incorrect and missed classifications:

node tests/evaluate.mjs all

The tests use an included hand-labelled corpus. Its results should be treated as development checks rather than a guarantee of real-world classification accuracy.

---

Project structure

yt-watch-log/
│
├── manifest.json
├── package.json
├── README.md
├── SECURITY.md
│
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
│
├── src/
│   ├── background.js
│   ├── content.js
│   ├── guard.js
│   ├── popup.html
│   ├── popup.js
│   ├── popup.css
│   ├── dashboard.html
│   ├── dashboard.js
│   ├── dashboard.css
│   ├── ui.css
│   ├── theme-boot.js
│   │
│   ├── core/
│   │   └── tracker.js
│   │
│   ├── lib/
│   │   ├── aggregate.js
│   │   ├── backup.js
│   │   ├── charts.js
│   │   ├── classifier.js
│   │   ├── compare.js
│   │   ├── csv.js
│   │   ├── db.js
│   │   ├── dom.js
│   │   ├── exporter.js
│   │   ├── icons.js
│   │   ├── loader.js
│   │   ├── lock.js
│   │   ├── lookup.js
│   │   ├── settings.js
│   │   ├── status.js
│   │   ├── theme.js
│   │   ├── themeui.js
│   │   └── time.js
│   │
│   └── fonts/
│       ├── sg.woff2
│       ├── sg-ext.woff2
│       └── LICENSE.txt
│
├── tests/
│   ├── aggregate.test.mjs
│   ├── classifier.test.mjs
│   ├── corpus.mjs
│   ├── evaluate.mjs
│   ├── fuzz.test.mjs
│   ├── helpers.mjs
│   ├── lock.test.mjs
│   ├── lookup.test.mjs
│   └── tracker.test.mjs
│
└── hard-to-remove/
    ├── README.md
    ├── 1-close-private-windows.reg
    ├── 2-force-install-from-web-store.reg
    └── 9-undo.reg

---

Typeface and licensing

The interface bundles Schibsted Grotesk locally.

The font is distributed under the SIL Open Font License, Version 1.1. Its licence is included at:

src/fonts/LICENSE.txt

No repository-wide project licence file is currently included. The font's licence should not be interpreted as a licence for the extension's source code.

---

Security

For additional information about data handling, permissions and security protections, see:

"SECURITY.md" (SECURITY.md)

For additional Windows administrator-policy configuration relating to Study Lock, see:

"hard-to-remove/README.md" (hard-to-remove/README.md)

---

YouTube Watch Log — Your viewing data stays yours.