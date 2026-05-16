<p align="center">
  <img src="icon.png" alt="" width="96" height="96" />
</p>

# Copilot 365 Exporter

A Chrome + Firefox browser extension that exports every Microsoft 365 Copilot chat for the signed-in user as a single ZIP archive of lossless raw JSON files.

## What it does

- Walks the delta-paginated `/chat/all` endpoint on `m365.cloud.microsoft` to list every chat in your history.
- Fetches each chat in full via `/chat/conversation/{id}`.
- Packages everything into a `copilot-365-exports-YYYYMMDD-HHMMSS.zip` with:
  - `index.json` — array of chat metadata + per-chat folder name + any errors.
  - `README.txt` — generated summary of the export.
  - `<sanitized-chat-name>--<short-id>/conversation.json` — the raw `rawConversationResponse` from the API, unaltered.

No data leaves your browser. The extension only uses your existing `m365.cloud.microsoft` cookies for authentication.

## Install

See [INSTALL.md](INSTALL.md).

## Use

1. Open https://m365.cloud.microsoft in any tab and sign in.
2. Click the extension icon → **Export all chats**.
3. Watch the progress bar. If you close the popup, the export keeps running in the background.
4. The ZIP lands in your Downloads folder when done.

## Known limits

- ~1000 chats × ~500 KB per chat ≈ 500 MB is a soft upper bound (JSZip holds the whole archive in memory).
- A single chat that fails (5xx, 429, network) is recorded in `index.json` with an `error` field and the export continues with the rest.
- The macOS native Copilot app is not supported — its auth token format isn't portable.

## License

MIT.
