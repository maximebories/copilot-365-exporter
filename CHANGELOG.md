# Changelog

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
