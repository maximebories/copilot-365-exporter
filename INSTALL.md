# Installation

## Chrome (unpacked, for development / local use)

1. Open `chrome://extensions/`.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the `chrome/` folder inside this repository.

The extension icon should appear in the Chrome toolbar.

## Firefox (temporary add-on)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `firefox/manifest.json` inside this repository.

Note: temporary add-ons in Firefox are removed when the browser closes. For permanent installation, the extension must be signed by Mozilla.

## Usage

1. Make sure you're signed in to https://m365.cloud.microsoft in a browser tab (any tab; the extension uses the shared cookie jar).
2. Click the extension icon → **Export all chats**.
3. The progress bar shows `n / total` as chats download.
4. When the export finishes, a ZIP file lands in your Downloads folder.

## Opening the ZIP

The ZIP uses UTF-8 filenames so chats with accents or non-Latin scripts (e.g. `Résume cet e-mail`, `Rédige une synthèse...`) keep their original names. Most unzippers handle this correctly, but macOS's bundled `unzip` command does **not** — it ignores the UTF-8 flag and fails with `Illegal byte sequence` on those folders.

**On macOS**, use any of these instead:

- Double-click the ZIP in Finder (calls `ditto` internally, works correctly).
- `ditto -x -k copilot-365-exports-*.zip dest/` from the CLI.
- [The Unarchiver](https://theunarchiver.com/) or `brew install unar`.
- `brew install p7zip` and `7z x copilot-365-exports-*.zip`.

**On Linux/Windows**, the default unzippers handle UTF-8 correctly — no special action needed.

The original chat names are always preserved verbatim in `index.json` regardless of how you extract the folder structure.

## Troubleshooting

- **"Sign in to Microsoft 365 Copilot in a browser tab first."** — Open https://m365.cloud.microsoft and sign in, then try again.
- **"job already running"** — Wait for the current export to finish (or click Cancel).
- **Some chats failed** — Click the "Errors" disclosure in the popup, or open `index.json` from the ZIP. Failed chats have an `error` field describing the reason.
- **The popup closed mid-export** — That's fine. Reopen it; the background was still working. State is persisted to `chrome.storage.local`.
- **`Illegal byte sequence` on macOS `unzip`** — See *Opening the ZIP* above. The ZIP is correct; macOS's `unzip` is the issue. Use `ditto` or Finder.
