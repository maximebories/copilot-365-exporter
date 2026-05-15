# Changelog

## [0.1.0] — 2026-05-15

Initial release.

- Bulk export of every Copilot 365 chat for the signed-in user.
- One-click "Export all chats" button in the extension popup.
- Background-owned export job — closes-resistant, persisted to `chrome.storage.local`.
- Live progress bar (`n / total`) and error list in the popup.
- Folder-per-chat ZIP layout with `index.json` summary and `README.txt`.
- Lossless: each `conversation.json` is the raw `rawConversationResponse` from the API.
- Chrome (Manifest V3) and Firefox (Manifest V2) builds.
