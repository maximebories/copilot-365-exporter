// Classic-script wrapper around export-job.js. Exposes self.ExportJob.
(function () {
  const FETCH_DELAY_MS = 500;
  const MAX_FOLDER_LEN = 80;

  function sanitizeName(name) {
    if (name == null) return "";
    let s = String(name).replace(/[<>:"/\\|?*\n\r\t]/g, "_").replace(/_+/g, "_").trim();
    if (s.length > MAX_FOLDER_LEN) {
      let end = MAX_FOLDER_LEN;
      // Avoid splitting a UTF-16 surrogate pair (would degrade to U+FFFD on encode).
      const c = s.charCodeAt(end - 1);
      if (c >= 0xd800 && c <= 0xdbff) end -= 1;
      s = s.slice(0, end);
    }
    return s;
  }

  function folderName(meta) {
    const sanitized = sanitizeName(meta.chatName) || "untitled";
    return sanitized + "--" + String(meta.conversationId).slice(0, 8);
  }

  function getLocalDateTimeString(now) {
    now = now || new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return (
      now.getFullYear() +
      pad(now.getMonth() + 1) +
      pad(now.getDate()) +
      "-" +
      pad(now.getHours()) +
      pad(now.getMinutes()) +
      pad(now.getSeconds())
    );
  }

  function createJob(opts) {
    return {
      jobId: opts.jobId,
      state: "idle",
      startedAt: new Date().toISOString(),
      sessionId: opts.sessionId,
      syncStateCursor: opts.initialSyncState,
      allChats: [],
      fetched: {},
      staged: {},
      errors: [],
      progress: { listed: 0, fetched: 0, errored: 0 },
      cancelled: false,
      result: null,
    };
  }

  async function listPhase(job, deps) {
    job.state = "listing";
    await deps.persist(job);
    deps.onProgress(job);
    let syncState = job.syncStateCursor;
    while (true) {
      if (job.cancelled) return;
      // Pass a snapshot of cumulative knownChats; .slice() so tests can
      // inspect the exact value passed per call (mocks capture by reference).
      const page = await deps.api.listAllChatsPage(syncState, job.allChats.slice());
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
      job.syncStateCursor = page.nextSyncState || syncState;
      await deps.persist(job);
      deps.onProgress(job);
      if (page.chats.length === 0 || added === 0 || !page.nextSyncState || page.nextSyncState === syncState) break;
      syncState = page.nextSyncState;
    }
  }

  async function fetchPhase(job, deps) {
    job.state = "fetching";
    await deps.persist(job);
    deps.onProgress(job);
    for (const meta of job.allChats) {
      if (job.cancelled) {
        job.state = "cancelled";
        await deps.persist(job);
        deps.onProgress(job);
        return false;
      }
      if (job.fetched[meta.conversationId] && job.staged[meta.conversationId]) continue;
      try {
        const conv = await deps.api.getConversation(meta.conversationId);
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
      await deps.persist(job);
      deps.onProgress(job);
      await deps.sleep(FETCH_DELAY_MS);
    }
    return true;
  }

  async function buildZip(job) {
    const zip = new self.JSZip();
    const indexEntries = [];
    for (const meta of job.allChats) {
      const folder = job.fetched[meta.conversationId] || null;
      const err = job.errors.find((e) => e.conversationId === meta.conversationId);
      indexEntries.push({
        folder,
        conversationId: meta.conversationId,
        chatName: meta.chatName || null,
        createTimeUtc: meta.createTimeUtc || null,
        updateTimeUtc: meta.updateTimeUtc || null,
        error: err ? err.reason : null,
      });
      if (folder && job.staged[meta.conversationId]) {
        zip.folder(folder).file("conversation.json", job.staged[meta.conversationId]);
      }
    }
    zip.file("index.json", JSON.stringify(indexEntries, null, 2));
    zip.file(
      "README.txt",
      [
        "Microsoft 365 Copilot chat export",
        "Generated: " + new Date().toISOString(),
        "Job ID: " + job.jobId,
        "Total chats listed: " + job.progress.listed,
        "Successfully exported: " + Object.keys(job.fetched).length,
        "Errored: " + job.errors.length,
        "",
        "Each <folder>/conversation.json contains the raw rawConversationResponse",
        "from GET https://m365.cloud.microsoft/chat/conversation/{id}.",
        "See index.json for the chat list and any errors.",
      ].join("\n"),
    );
    return await zip.generateAsync({ type: "blob" });
  }

  async function runExport(job, deps) {
    try {
      if (job.state !== "fetching") {
        await listPhase(job, deps);
      }
      if (job.cancelled) {
        job.state = "cancelled";
        await deps.persist(job);
        deps.onProgress(job);
        return job;
      }
      const completed = await fetchPhase(job, deps);
      if (!completed) return job;
      job.state = "zipping";
      await deps.persist(job);
      deps.onProgress(job);
      const blob = await buildZip(job);
      job.result = {
        filename: "copilot-365-exports-" + getLocalDateTimeString() + ".zip",
        blob,
      };
      job.state = "downloading";
      await deps.persist(job);
      deps.onProgress(job);
      job.result.downloadId = await deps.triggerDownload(job.result.blob, job.result.filename);
      job.state = "done";
      await deps.persist(job);
      deps.onProgress(job);
      return job;
    } catch (e) {
      job.state = "errored";
      job.fatalError = e && e.message ? e.message : String(e);
      await deps.persist(job);
      deps.onProgress(job);
      return job;
    }
  }

  self.ExportJob = { createJob, runExport, getLocalDateTimeString, folderName, sanitizeName };
})();
