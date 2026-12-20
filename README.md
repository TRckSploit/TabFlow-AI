# Tab Auto Grouper

A powerful Chrome extension that automatically organizes your tabs into groups based on hostname, manages duplicates, detects stale tabs, and gives you full control over your browsing workspace.

## Features

### Core — Auto Grouping
- **Hostname-based grouping** — New tabs are automatically grouped by website hostname
- **Smart redirect detection** — Login/logout/SSO redirects stay in the original group (detects `redirect_uri`, `post_logout_redirect_uri`, and 15+ redirect params)
- **HTTP header tracking** — Uses actual Referer/Origin headers via `webRequest` API for accurate redirect chain handling
- **Custom rules** — Define your own domain-to-group mappings (e.g., group `claude.ai` and `anthropic.com` together)
- **Auto-merge on rename** — Rename a tab group to match an existing one and they merge automatically
- **Last-tab protection** — Groups always keep at least one tab

### Group Manager
- **See all groups** — View every tab group even if they're off-screen in the tab bar
- **GO button** — Jump to any group instantly (moves it to the front of the tab bar)
- **Collapse/Expand** — Collapse or expand individual groups, or all at once
- **Close groups** — Remove groups you no longer need
- **Merge groups** — Combine two groups into one

### Duplicate Finder
- **Hostname-based detection** — Finds all tabs on the same domain
- **Expandable view** — Click to see every tab for each duplicate hostname
- **Per-tab actions** — GO (switch to tab), Close (remove tab), Move (to any group)
- **Bulk actions** — "Keep One & Close Rest" or "Close All" per hostname
- **Auto-dedup** — Optionally auto-close exact duplicate URLs in the background

### Focus Mode
- **Hide groups** — Temporarily remove tab groups from Chrome to declutter
- **Unhide** — Restore hidden groups with all their URLs intact
- **Unhide All** — Bring back everything at once

### Stale Tab Detector
- **Finds unused tabs** — Highlights tabs you haven't visited in 7+ days
- **One-click cleanup** — Close stale tabs individually or all at once

### Tab Search
- **Search all tabs** — Find any open tab by title or URL
- **Switch or close** — Jump to a tab or close it from the search results

### Memory Monitor
- **Per-group memory usage** — See estimated memory consumption per tab group
- **Visual bars** — Color-coded memory indicators

### Tab Notes
- **Add notes to tabs** — Attach a quick note to any active tab
- **Persistent** — Notes survive tab reloads

### Share Group
- **Copy group URLs** — Export all URLs in a group to clipboard for sharing

### Analytics
- **Tab statistics** — Total tabs, groups, and browsing patterns
- **History loading** — Load tab groups from Chrome history (configurable: 1-30 days)

### Keyboard Shortcuts
| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+C` / `Cmd+Shift+C` | Collapse all groups |
| `Ctrl+Shift+E` / `Cmd+Shift+E` | Expand all groups |
| `Ctrl+Shift+D` / `Cmd+Shift+D` | Clean duplicate tabs |

## Installation

### From Source (Developer Mode)
1. Clone this repository:
   ```bash
   git clone https://github.com/YourUsername/tab-auto-grouper.git
   ```
2. Open Chrome and go to `chrome://extensions`
3. Enable **Developer mode** (toggle in top right)
4. Click **Load unpacked**
5. Select the `tab-auto-grouper` folder

### From Chrome Web Store
*(Coming soon)*

## How It Works

### Auto-Grouping Logic
1. **New tab opened** → Grouped by hostname (e.g., `github.com` → "Github" group)
2. **Tab navigates to new domain** → Moved to matching group, or new group created
3. **Login/SSO redirect** → Tab stays in original group if `redirect_uri` points back
4. **Custom rules** → User-defined domain groupings override defaults

### Redirect Detection
The extension tracks redirects using multiple signals:
- URL parameters (`redirect_uri`, `return_to`, `callback_url`, etc.)
- HTTP Referer/Origin headers (via `webRequest` API)
- Navigation source tracking (via `webNavigation` API)

This ensures login pages (Google SSO, Microsoft, Auth0, Okta, etc.) don't create unwanted tab groups.

## Permissions

| Permission | Why |
|-----------|-----|
| `tabs` | Read tab URLs and titles for grouping |
| `tabGroups` | Create, update, and manage tab groups |
| `history` | Load tab groups from browsing history |
| `storage` | Save settings, custom rules, hidden groups |
| `webRequest` | Track HTTP Referer/Origin for redirect detection |
| `webNavigation` | Track navigation chains for redirect detection |

## Privacy

- **No data leaves your browser** — All processing happens locally
- **No analytics or tracking** — Zero telemetry
- **No external servers** — The extension works entirely offline
- See [PRIVACY.md](PRIVACY.md) for the full privacy policy

## Tech Stack

- Chrome Extension Manifest V3
- Vanilla JavaScript (no frameworks, no build step)
- Chrome APIs: `tabs`, `tabGroups`, `history`, `storage`, `webRequest`, `webNavigation`

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Commit your changes: `git commit -m 'Add my feature'`
4. Push to the branch: `git push origin feature/my-feature`
5. Open a Pull Request

## License

MIT License — see [LICENSE](LICENSE)

## Changelog

See [CHANGELOG.md](CHANGELOG.md)
