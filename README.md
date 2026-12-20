<p align="center">
  <img src="icons/icon128.png" alt="TabFlow" width="80" />
</p>

<h1 align="center">TabFlow — AI-Powered Tab Grouper</h1>
<p align="center"><strong>Your Chrome tabs, finally organized — with AI</strong></p>
<p align="center">
  <em>Auto-group by hostname. AI-categorize by topic. Kill duplicates. Focus mode. Zero API keys needed.</em>
</p>
<p align="center">
  <a href="#installation"><img src="https://img.shields.io/badge/Chrome-Extension-4285f4?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Chrome Extension" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-34a853?style=for-the-badge" alt="MIT License" /></a>
  <a href="#privacy"><img src="https://img.shields.io/badge/Privacy-100%25_Local-ea4335?style=for-the-badge&logo=shield&logoColor=white" alt="Privacy" /></a>
  <a href="#ai-smart-groups"><img src="https://img.shields.io/badge/AI-Built--In-845ef7?style=for-the-badge&logo=brain&logoColor=white" alt="AI Built-In" /></a>
</p>

---

## Why TabFlow?

You have 50+ tabs open. Some are work, some are personal, some are that recipe you'll "read later." Chrome's tab bar is a mess. Sound familiar?

**TabFlow fixes this automatically.** Every new tab gets grouped by hostname. Login redirects stay in the right group. Duplicates get caught. Stale tabs get flagged. And with **built-in AI**, TabFlow can analyze all your tabs and suggest smart topic-based groups — no API key, no cloud, everything runs in your browser.

---

<p align="center">
  <img src="screenshots/feature-auto-group.png" alt="Auto-Group Feature" width="750" />
</p>

---

<p align="center">
  <img src="screenshots/feature-popup.png" alt="Extension Features" width="750" />
</p>

---

## Features

### Auto Grouping
- **Hostname-based** — New tabs are instantly grouped by website (`github.com` → "Github" group)
- **Redirect-aware** — Login/logout/SSO pages stay in the original group (supports 15+ redirect params)
- **HTTP header tracking** — Uses actual Referer/Origin headers for accurate redirect chain handling
- **Custom rules** — Group `claude.ai` + `anthropic.com` together, or any domains you choose
- **Auto-merge** — Rename a group to match an existing one and they merge instantly

### AI Smart Groups
- **One-click AI categorize** — Analyzes all your tabs using a lightweight ML model and suggests topic-based groups
- **Built-in model** — Uses `all-MiniLM-L6-v2` (22MB, downloads once) — no API key, no cloud, no cost
- **Editable suggestions** — Rename groups, remove tabs, skip clusters before applying
- **Per-group undo** — Applied a group you don't like? Undo just that one
- **AI Search** — Semantic search across all tabs ("find my shopping tabs")
- **100% private** — Model runs entirely in your browser, nothing leaves your machine

### Duplicate Finder
- **Hostname scan** — Finds all tabs on the same domain
- **Per-tab actions** — GO (switch), Close, or Move to any group
- **Bulk cleanup** — "Keep One & Close Rest" or "Close All" per hostname
- **Auto-dedup** — Optionally auto-close exact duplicate URLs in background

### Focus Mode
- **Hide groups** — Temporarily remove tab groups from Chrome to declutter
- **Unhide anytime** — Restore hidden groups with all URLs intact
- **Unhide All** — Bring back everything at once

### Group Manager
- **See all groups** — Even the ones off-screen in the tab bar
- **GO button** — Jump to any group instantly
- **Collapse/Expand** — Individual or all at once
- **Merge & Close** — Combine groups or remove them

### Stale Tab Detector
- **7-day threshold** — Finds tabs you haven't visited in a week
- **One-click cleanup** — Close stale tabs individually or all at once

### More
- **Tab Search** — Find any tab by title or URL
- **Memory Monitor** — Per-group estimated memory usage with visual bars
- **Tab Notes** — Attach quick notes to any active tab
- **Share Group** — Copy all URLs in a group to clipboard
- **History Import** — Load tab groups from Chrome history (1–30 days, configurable)
- **Last-tab protection** — Groups always keep at least one tab

### Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+C` / `Cmd+Shift+C` | Collapse all groups |
| `Ctrl+Shift+E` / `Cmd+Shift+E` | Expand all groups |
| `Ctrl+Shift+D` / `Cmd+Shift+D` | Clean duplicate tabs |

---

## Installation

### From Chrome Web Store
*(Coming soon)*

### From Source (Developer Mode)
```bash
git clone https://github.com/TRckSploit/TabFlow-AI.git
```
1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode** (top right toggle)
3. Click **Load unpacked**
4. Select the `TabFlow` folder

---

## How It Works

```
New tab opened
    │
    ▼
┌──────────────────────┐
│ Match hostname to     │
│ existing tab group?   │
└──────┬───────────────┘
       │
  YES ─┤── Move tab into that group
       │
  NO ──┤── Is it a login/SSO redirect?
       │       │
       │  YES ─┤── Check redirect_uri, Referer, Origin
       │       │── Destination matches original group? → Stay
       │       │── Otherwise → New group
       │       │
       │  NO ──┤── Create new group from hostname
       │
    ▼
Group highlighted + moved to front


AI Smart Groups (on-demand)
    │
    ▼
┌──────────────────────┐
│ Analyze all tabs with │
│ ML embeddings model   │
└──────┬───────────────┘
       │
    ▼
Suggest topic-based clusters
       │
    ▼
User edits / applies / undoes per cluster
```

---

## Permissions

| Permission | Why |
|-----------|-----|
| `tabs` | Read tab URLs and titles for grouping |
| `tabGroups` | Create, update, and manage tab groups |
| `history` | Load tab groups from browsing history |
| `storage` | Save settings, custom rules, hidden groups |
| `webRequest` | Read Referer/Origin headers for redirect detection |
| `webNavigation` | Track navigation chains for redirect detection |
| `offscreen` | Run AI model inference in background (stays alive when popup closes) |

---

## Privacy

> **No data leaves your browser.** Zero analytics. Zero tracking. Zero external servers. Everything runs 100% locally.

See [PRIVACY.md](PRIVACY.md) for the full privacy policy.

---

## Tech Stack

- Chrome Extension Manifest V3
- Vanilla JavaScript — no frameworks, no build step
- **AI Engine**: [Transformers.js](https://huggingface.co/docs/transformers.js) + `all-MiniLM-L6-v2` (22MB, runs 100% in-browser)
- Chrome APIs: `tabs`, `tabGroups`, `history`, `storage`, `webRequest`, `webNavigation`, `offscreen`
- Architecture: Background → Offscreen Document → Sandbox (for CSP-safe ML inference)

---

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Commit your changes: `git commit -m 'Add my feature'`
4. Push to the branch: `git push origin feature/my-feature`
5. Open a Pull Request

---

## Roadmap

- [x] AI-powered Smart Groups (built-in ML model, no API key)
- [x] Focus Mode (hide/unhide tab groups)
- [x] Duplicate Finder with hostname detection
- [x] Stale Tab Detector
- [x] Plug-and-Play toggle (disable/re-enable all grouping)
- [x] Per-cluster undo for AI suggestions
- [ ] Cross-device sync via Chrome sync storage
- [ ] Color theme customization
- [ ] Onboarding tutorial on first install
- [ ] Firefox support (via contextualIdentities API)
- [ ] Import/Export group configurations

---

## License

MIT — see [LICENSE](LICENSE)

## Changelog

See [CHANGELOG.md](CHANGELOG.md)
