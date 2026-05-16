# Changelog

## [0.1.8] — 2026-05-16

- Branding: replaced the placeholder icon set with a new Copilot-gradient download/tray icon. Regenerated from a 1024×1024 source at every size browser extension stores recommend — 16, 32, 48, 96, 128 — so the toolbar (16/32 hi-DPI), extension management page (48), Firefox `about:addons` hi-DPI (96), and Web Store / install dialog (128) each get a pixel-perfect render rather than a downscaled 128. Manifests declare all five in both `icons` and `action.default_icon`. Popup header now uses `icon48.png` (oversampled for retina at the 20pt display size). Deleted the old `icon.svg`.
- Packaging: stripped ~23 KB of dead weight from each shipped build. The ESM modules `copilot-api.js` and `export-job.js` were present in `chrome/` and `firefox/` but never loaded at runtime — only the `*.iife.js` wrappers are referenced by the manifest (Firefox) and `importScripts` (Chrome). Removed from both builds. The shipped Chrome/Firefox payloads now contain only files actually loaded by the browser.

## [0.1.7] — 2026-05-16

- UI: rebuilt the popup against Fluent 2 design tokens (Microsoft's current web design system, used by M365 Copilot itself). Segoe UI Variable / Segoe UI typography, Fluent 2 brand-blue primary button, subtle bordered secondary button, thin rounded brand-colored progress bar, focus rings, accessible status `aria-live` region, product icon in the header. Theme follows `prefers-color-scheme` — auto light/dark matching the OS and browser preference, which is the same signal the M365 Copilot site uses for its own theme. Added a defensive `max-height` + word-wrap on the status text so any future runaway error string (cf. v0.1.6 Firefox data: URL echo) can't blow out the popup geometry.

## [0.1.6] — 2026-05-16

- Fix: Firefox build failed at the final download step with `Type error for parameter options (Error processing url: Error: Access denied for URL data:application/zip;base64,…)` — Firefox rejects `data:` URLs in `downloads.download()` as a security policy, and the giant rejected URL was being rendered back into the popup as a wall of base64 text. Firefox MV3 background scripts run as event pages (not service workers), so `URL.createObjectURL(blob)` is available; the Firefox build now uses an object URL and revokes it on `downloads.onChanged` completion. Chrome still uses the FileReader → data URL path because MV3 service workers can't `createObjectURL`. First justified divergence in `background.js` between the two builds.

## [0.1.5] — 2026-05-16

- Migrate the `firefox/` build to Manifest V3. Firefox 109+ required. `browser_action` → `action`, the `m365.cloud.microsoft` host pattern moved from `permissions` to `host_permissions`, `background.persistent` removed. Firefox MV3 keeps `background.scripts` (event page), so the IIFE bundle load order is unchanged and the `FileReader` data-URL download path keeps working.

## [0.1.4] — 2026-05-16

- Fix: `sanitizeName` could leave a lone UTF-16 high surrogate when truncating a >80-code-unit `chatName` if the cut landed mid-emoji (e.g., 81 units = `"X" + 40 × "🎉"`). UTF-8 encoding then degraded that to U+FFFD (`�`) in the folder name. Now backs off one code unit when the cut hits a high surrogate. The actual `chatName` in JSON was never affected. Works for Arabic, Hebrew, Hindi, Chinese, Japanese, Korean, Greek, Russian, French, and emoji chat names — all extract correctly via `ditto`, Finder, and `unar`.
- Docs: INSTALL.md now explains macOS's bundled `unzip` doesn't honor the UTF-8 flag in ZIP file headers; use `ditto`, Finder, The Unarchiver, or 7-Zip. Affects every non-ASCII script, not just French.

## [0.1.3] — 2026-05-15

- Fix: pagination stalled on the first ~18 chats. The server uses `body.state.conversationPageHistoryList.chats` (the chats the client already has) to compute the next delta. Previously we sent an empty array on every page, so the server kept returning the same first page. Now `listAllChatsPage(syncState, knownChats)` takes a `knownChats` snapshot and `listPhase` passes the accumulated `allChats` to each call. Loop now also terminates on "no new unique IDs added in this page" in addition to the existing "empty page" and "no nextSyncState" checks. Verified live: 51 chats paginated in 4 calls.

## [0.1.2] — 2026-05-15

- Fix: `/chat/all` was returning either an HTML SPA shell or a `Cannot read properties of undefined` error because (a) the previous `deliveredSegments: [{1970..now}]` told the server "client is fully synced, return nothing new" — the inverted reading of the field's semantics — and (b) the request body was missing the `state.conversationPageHistoryList` field the server reads to compute the delta. Now: empty `deliveredSegments: []` plus `state: {conversationPageHistoryList: {chats: []}}` triggers a full delivery on the first call.
- Fix: `URL.createObjectURL` was removed from MV3 service workers in Chrome 93+, breaking the final download step with "URL.createObjectURL is not a function". Switched to `FileReader.readAsDataURL` → `chrome.downloads.download` with a data URL.

## [0.1.1] — 2026-05-15

- Fix: send `Accept: application/json` on `/chat/all` and `/chat/conversation/{id}` requests. Without it, the server content-negotiates and returns the M365 Copilot HTML SPA shell (status 200) which the JSON parser can't read — the export silently failed at the preflight step.
- Fix: keep the failure message visible in the popup across the 500 ms refresh tick. Previously a failed click reset back to "Ready." within half a second, making the failure invisible.

## [0.1.0] — 2026-05-15

Initial release.

- Bulk export of every Copilot 365 chat for the signed-in user.
- One-click "Export all chats" button in the extension popup.
- Background-owned export job — closes-resistant, persisted to `chrome.storage.local`.
- Live progress bar (`n / total`) and error list in the popup.
- Folder-per-chat ZIP layout with `index.json` summary and `README.txt`.
- Lossless: each `conversation.json` is the raw `rawConversationResponse` from the API.
- Chrome (Manifest V3) and Firefox (Manifest V2) builds.
