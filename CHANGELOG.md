# Changelog — TabFlow

## [2.0.0] - 2024-12-20

### Added
- Auto-grouping by hostname with smart redirect detection
- HTTP Referer/Origin tracking via webRequest API for accurate login/logout handling
- Custom rules for user-defined domain groupings
- Auto-merge when renaming a group to match an existing one
- Duplicate Finder with per-tab actions (GO, Close, Move to group, Keep One)
- Focus Mode — hide/unhide tab groups to declutter Chrome
- Stale Tab Detector — find tabs unused for 7+ days
- Tab Search — find any open tab by title or URL
- Memory Monitor — per-group estimated memory usage
- Tab Notes — attach notes to any tab
- Share Group — copy all URLs in a group to clipboard
- History loading with configurable date range (1-30 days)
- Keyboard shortcuts (Collapse All, Expand All, Clean Duplicates)
- Last-tab protection — groups always keep at least one tab
- Auto-dedup — optionally auto-close exact duplicate URLs
- Tab limit warning

### Fixed
- Groups no longer lose tabs when new tabs join (was caused by `tabs.move` ungrouping)
- Login/logout redirects no longer create unwanted tab groups
- Google/Gmail/Google Docs properly separated into distinct groups
- MetaMask no longer mismatched into unrelated groups

## [1.0.0] - 2024-12-20

### Added
- Initial release with basic tab grouping
- Popup UI for managing groups
- History-based group loading
