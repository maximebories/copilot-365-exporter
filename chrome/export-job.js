// Stateful export orchestrator. Receives an api object and a `persist` callback
// so the same code drives the real extension and the Vitest tests.
//
// Job state machine:
//   idle → listing → fetching → zipping → downloading → done
//                              ↘ cancelled                ↘ errored

import { INITIAL_SYNC_STATE } from "./copilot-api.js";

export const FETCH_DELAY_MS = 500;
const MAX_FOLDER_LEN = 80;

export function sanitizeName(name) {
  if (name == null) return "";
  let s = String(name)
    .replace(/[<>:"/\\|?*\n\r\t]/g, "_")
    .replace(/_+/g, "_")
    .trim();
  if (s.length > MAX_FOLDER_LEN) {
    let end = MAX_FOLDER_LEN;
    // If the cut would land between a UTF-16 surrogate pair, back off by one
    // so we don't leave a lone high surrogate. Without this, names like
    // "X" + 40×"🎉" (81 code units) get truncated mid-emoji and the lone
    // surrogate becomes U+FFFD (�) when UTF-8 encoded by JSZip.
    const c = s.charCodeAt(end - 1);
    if (c >= 0xd800 && c <= 0xdbff) end -= 1;
    s = s.slice(0, end);
  }
  return s;
}

export function folderName({ chatName, conversationId }) {
  const sanitized = sanitizeName(chatName) || "untitled";
  const suffix = String(conversationId).slice(0, 8);
  return `${sanitized}--${suffix}`;
}

export function getLocalDateTimeString(now = new Date()) {
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const h = String(now.getHours()).padStart(2, "0");
  const mi = String(now.getMinutes()).padStart(2, "0");
  const se = String(now.getSeconds()).padStart(2, "0");
  return `${y}${mo}${d}-${h}${mi}${se}`;
}

export function createJob({ jobId, initialSyncState = INITIAL_SYNC_STATE, sessionId }) {
  return {
    jobId,
    state: "idle",
    startedAt: new Date().toISOString(),
    sessionId,
    syncStateCursor: initialSyncState,
    allChats: [],
    fetched: {}, // conversationId -> folderName
    staged: {},  // conversationId -> JSON string (in-memory only, not persisted)
    errors: [],  // [{conversationId, reason}]
    progress: { listed: 0, fetched: 0, errored: 0 },
    cancelled: false,
    result: null, // {filename, downloadId, blob}
  };
}

async function listPhase(job, { api, persist, onProgress }) {
  job.state = "listing";
  await persist(job);
  onProgress(job);

  // Resume rule:
  //   - If state was "fetching" already (worker-death resume), allChats is
  //     complete and we skip listing entirely.
  //   - Otherwise (idle or listing), walk pages from job.syncStateCursor.
  //     Pre-seeded entries (e.g. the preflight first page from background.js)
  //     stay in place and we dedupe by conversationId.
  let syncState = job.syncStateCursor;
  while (true) {
    if (job.cancelled) return;
    // Pass a snapshot of our cumulative knownChats so the server can advance
    // the delta. The .slice() is defensive: the body is JSON-stringified at
    // request time so a live reference would be safe at runtime, but it lets
    // tests inspect the exact value passed per call.
    const page = await api.listAllChatsPage(syncState, job.allChats.slice());
    const knownIds = new Set(job.allChats.map((m) => m.conversationId));
    let added = 0;
    for (const c of page.chats) {
      if (!knownIds.has(c.conversationId)) {
        job.allChats.push(c);
        knownIds.add(c.conversationId);
        added++;
      }
    }
    job.progress.listed = job.allChats.length;
    job.syncStateCursor = page.nextSyncState ?? syncState;
    await persist(job);
    onProgress(job);
    // Stop when the server made no progress: either no chats at all, no new
    // unique chats added, or a stable/missing syncState.
    if (page.chats.length === 0 || added === 0 || !page.nextSyncState || page.nextSyncState === syncState) break;
    syncState = page.nextSyncState;
  }
}

async function fetchPhase(job, { api, persist, onProgress, sleep }) {
  job.state = "fetching";
  await persist(job);
  onProgress(job);

  for (const meta of job.allChats) {
    if (job.cancelled) {
      job.state = "cancelled";
      await persist(job);
      onProgress(job);
      return false;
    }
    if (job.fetched[meta.conversationId] && job.staged[meta.conversationId]) continue;

    try {
      const conv = await api.getConversation(meta.conversationId);
      job.staged[meta.conversationId] = JSON.stringify(conv, null, 2);
      job.fetched[meta.conversationId] = folderName(meta);
    } catch (e) {
      job.errors.push({
        conversationId: meta.conversationId,
        reason: e && e.message ? e.message : String(e),
      });
      job.progress.errored++;
    }
    job.progress.fetched++;
    await persist(job);
    onProgress(job);
    await sleep(FETCH_DELAY_MS);
  }
  return true;
}

async function buildZip(job, { JSZipCtor }) {
  const zip = new JSZipCtor();

  const indexEntries = [];
  for (const meta of job.allChats) {
    const folder = job.fetched[meta.conversationId];
    const err = job.errors.find((e) => e.conversationId === meta.conversationId);
    const entry = {
      folder: folder ?? null,
      conversationId: meta.conversationId,
      chatName: meta.chatName ?? null,
      createTimeUtc: meta.createTimeUtc ?? null,
      updateTimeUtc: meta.updateTimeUtc ?? null,
      error: err ? err.reason : null,
    };
    indexEntries.push(entry);

    if (folder && job.staged[meta.conversationId]) {
      const dir = zip.folder(folder);
      dir.file("conversation.json", job.staged[meta.conversationId]);
    }
  }

  zip.file("index.json", JSON.stringify(indexEntries, null, 2));
  zip.file(
    "README.txt",
    [
      "Microsoft 365 Copilot chat export",
      `Generated: ${new Date().toISOString()}`,
      `Job ID: ${job.jobId}`,
      `Total chats listed: ${job.progress.listed}`,
      `Successfully exported: ${Object.keys(job.fetched).length}`,
      `Errored: ${job.errors.length}`,
      "",
      "Each <folder>/conversation.json contains the raw `rawConversationResponse`",
      "from GET https://m365.cloud.microsoft/chat/conversation/{id}.",
      "See index.json for the chat list and any errors.",
    ].join("\n"),
  );

  return await zip.generateAsync({ type: "blob" });
}

export async function runExport(job, deps) {
  const {
    api,
    persist = async () => {},
    onProgress = () => {},
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    JSZipCtor = globalThis.JSZip,
    triggerDownload = null,
    timeStringFn = getLocalDateTimeString,
  } = deps;

  try {
    if (job.state !== "fetching") {
      await listPhase(job, { api, persist, onProgress });
    }
    if (job.cancelled) {
      job.state = "cancelled";
      await persist(job);
      onProgress(job);
      return job;
    }

    const completed = await fetchPhase(job, { api, persist, onProgress, sleep });
    if (!completed) return job;

    job.state = "zipping";
    await persist(job);
    onProgress(job);

    if (!JSZipCtor) {
      // In tests we build a tiny stub Blob so the orchestrator stays testable
      // without bundling JSZip into Node.
      const fakeContent = JSON.stringify({
        chats: job.allChats.length,
        fetched: Object.keys(job.fetched).length,
        errors: job.errors.length,
      });
      job.result = {
        filename: `copilot-365-exports-${timeStringFn()}.zip`,
        blob: new Blob([fakeContent], { type: "application/zip" }),
      };
    } else {
      const blob = await buildZip(job, { JSZipCtor });
      job.result = {
        filename: `copilot-365-exports-${timeStringFn()}.zip`,
        blob,
      };
    }

    job.state = "downloading";
    await persist(job);
    onProgress(job);

    if (triggerDownload) {
      job.result.downloadId = await triggerDownload(job.result.blob, job.result.filename);
    }

    job.state = "done";
    await persist(job);
    onProgress(job);
    return job;
  } catch (e) {
    job.state = "errored";
    job.fatalError = e && e.message ? e.message : String(e);
    await persist(job);
    onProgress(job);
    return job;
  }
}
