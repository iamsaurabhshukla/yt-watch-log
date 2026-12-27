# Security and privacy

**Network:** none by default. If (and only if) you switch on video lookup, video IDs are sent to `www.youtube.com` or
`www.googleapis.com` without cookies; the page policy allows no other destination. No remote code, fonts or images. No accounts, analytics or cloud.

**Permissions (minimal):** `storage`, `alarms`, `idle`, `unlimitedStorage`, `scripting`, and access to only
`youtube.com`, `m.youtube.com`, `music.youtube.com`. No `tabs`, `history`, `cookies`, `downloads`, `webRequest`
or "all sites".

**What is stored (locally, in this browser profile):** video id, title, channel, YouTube's category and the first 500 characters of the description (used only for sorting), and time/tab/state data. Not stored:
search queries, comments, account info, cookies, page contents.

**Hardening:**
- Strict extension-page CSP; no `eval`, no inline scripts, no `innerHTML`; titles and channels are always inserted as text.
- The content script runs in the isolated world, only reads the page, and never changes it.
- The background validates every message (sender id, YouTube origin, top frame, schema, value ranges). Web pages
  cannot pause tracking or read data.
- Imported backups are untrusted: every field is validated and unknown fields dropped.
- CSV cells starting with `= + - @` are neutralised against spreadsheet formula injection.
- Crash-safe: finished records are saved before they are removed from the queue and written with stable ids,
  so re-writing never duplicates.
- **Honesty log:** every time tracking could not observe (sleep, pause, restart, unresponsive tab) is recorded and shown.

**Delete everything:** Settings -> Your data -> Delete -> *everything*, or remove the extension.

**Study lock:** while a lock runs, each opened video's ID is sent to `www.youtube.com` (no cookies) to check its channel and
category, even if video lookup is off. The lock and a salted hash of the partner code are stored in this browser.
