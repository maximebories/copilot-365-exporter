// In Firefox MV3 the manifest loads jszip.min.js, copilot-api.iife.js,
// and export-job.iife.js before this file (see background.scripts order).
// Firefox MV3 keeps event-page-style background scripts, so the IIFE bundle
// order works as-is — no importScripts() needed (that's chrome/background.js).

const { createApi, INITIAL_SYNC_STATE } = self.CopilotApi;
const { createJob, runExport, getLocalDateTimeString } = self.ExportJob;

const STORAGE_KEY = "exportJob";
let activeJob = null;

async function persist(job) {
  // Strip the in-memory staged blobs and the final ZIP Blob before persisting
  // (both can be megabytes; chrome.storage.local has a 5 MB default quota).
  const persistable = {
    ...job,
    staged: undefined,
    result: job.result ? { ...job.result, blob: undefined } : null,
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: persistable });
}

async function loadPersisted() {
  const o = await chrome.storage.local.get(STORAGE_KEY);
  return o[STORAGE_KEY] ?? null;
}

function statusOf(job) {
  if (!job) return { state: "idle", progress: { listed: 0, fetched: 0, errored: 0 }, errors: [] };
  return {
    jobId: job.jobId,
    state: job.state,
    progress: job.progress,
    errors: job.errors,
    fatalError: job.fatalError ?? null,
    resultFilename: job.result?.filename ?? null,
  };
}

function broadcastStatus(job) {
  chrome.runtime.sendMessage({ type: "jobStatus", status: statusOf(job) }).catch(() => {});
}

async function triggerDownload(blob, filename) {
  // Mirror of chrome/background.js: read the blob as a data: URL and hand it
  // to chrome.downloads. This is the same code path used by Chrome's MV3
  // service worker since URL.createObjectURL was removed from SW contexts.
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
  return await new Promise((resolve, reject) => {
    chrome.downloads.download({ url: dataUrl, filename, saveAs: false }, (downloadId) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(downloadId);
    });
  });
}

async function startExport() {
  const existing = await loadPersisted();
  if (existing && ["listing", "fetching", "zipping", "downloading"].includes(existing.state)) {
    return { ok: false, error: "job already running" };
  }

  const sessionId = crypto.randomUUID();
  const api = createApi({ fetch: fetch.bind(self), sessionId });

  // Preflight: probe /chat/all so 401/403 surface synchronously.
  let firstPage;
  try {
    firstPage = await api.listAllChatsPage(INITIAL_SYNC_STATE);
  } catch (e) {
    const msg = String(e?.message ?? e);
    if (msg.includes("HTTP 401") || msg.includes("HTTP 403")) {
      return { ok: false, error: "Sign in to Microsoft 365 Copilot in a browser tab first." };
    }
    return { ok: false, error: msg };
  }

  const job = createJob({
    jobId: `${getLocalDateTimeString()}-${sessionId.slice(0, 4)}`,
    initialSyncState: INITIAL_SYNC_STATE,
    sessionId,
  });
  job.allChats = [...firstPage.chats];
  job.progress.listed = firstPage.chats.length;
  job.syncStateCursor = firstPage.nextSyncState ?? INITIAL_SYNC_STATE;
  job.state = "listing";
  await persist(job);
  activeJob = job;

  runExport(job, {
    api,
    persist,
    onProgress: broadcastStatus,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    triggerDownload,
  }).catch((e) => console.error("runExport crashed:", e));

  return { ok: true, jobId: job.jobId };
}

async function cancelExport() {
  if (activeJob) activeJob.cancelled = true;
  const persisted = await loadPersisted();
  if (persisted && !["done", "errored", "cancelled", "idle"].includes(persisted.state)) {
    persisted.cancelled = true;
    await persist(persisted);
  }
  return { ok: true };
}

async function getStatus() {
  if (activeJob) return statusOf(activeJob);
  return statusOf(await loadPersisted());
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg?.type === "startExport") sendResponse(await startExport());
      else if (msg?.type === "cancelExport") sendResponse(await cancelExport());
      else if (msg?.type === "getStatus") sendResponse(await getStatus());
      else sendResponse({ ok: false, error: `unknown message type: ${msg?.type}` });
    } catch (e) {
      sendResponse({ ok: false, error: e?.message ?? String(e) });
    }
  })();
  return true;
});
