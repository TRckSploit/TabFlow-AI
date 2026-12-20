# Privacy Policy — Tab Auto Grouper

**Last updated:** December 20, 2024

## Data Collection

Tab Auto Grouper does **not** collect, store, or transmit any personal data. All processing happens entirely within your browser.

## What the extension accesses

| Data | Purpose | Stored? | Sent anywhere? |
|------|---------|---------|----------------|
| Tab URLs and titles | Group tabs by hostname | In-memory only (cleared on restart) | No |
| Browsing history | Load history-based tab groups (user-initiated) | Never stored | No |
| HTTP Referer/Origin headers | Detect login/SSO redirects to keep tabs in the right group | In-memory for 30 seconds, then discarded | No |
| Extension settings | Save your preferences (auto-group on/off, custom rules) | Local browser storage only | No |
| Hidden group data | Remember which groups you hid in Focus Mode | Local browser storage only | No |
| Tab notes | Store notes you attach to tabs | Local browser storage only | No |

## What the extension does NOT do

- Does not track your browsing activity
- Does not send any data to external servers
- Does not use analytics, telemetry, or crash reporting
- Does not collect personal information
- Does not modify web page content
- Does not inject scripts into web pages
- Does not access cookies, passwords, or form data
- Does not communicate with any third-party services

## Data Storage

All data is stored locally using Chrome's `chrome.storage.local` and `chrome.storage.session` APIs:
- `chrome.storage.local` — Persistent settings, custom rules, hidden groups, tab notes
- `chrome.storage.session` — Temporary per-tab hostname tracking (cleared when Chrome closes)

## Permissions Justification

- **tabs** — Required to read tab URLs/titles for grouping
- **tabGroups** — Required to create and manage tab groups
- **history** — Required only when user clicks "Open History as Tab Groups"
- **storage** — Required to save settings and custom rules
- **webRequest** — Required to read HTTP Referer/Origin headers for redirect detection (no request modification)
- **webNavigation** — Required to track navigation chains for redirect detection
- **host_permissions: <all_urls>** — Required by webRequest to read headers on any site

## Open Source

This extension is open source. You can audit the complete source code at any time.

## Contact

For questions about this privacy policy, open an issue on the GitHub repository.
