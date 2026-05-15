const els = {
  status: document.getElementById("status-text"),
  progressBar: document.getElementById("progress-bar"),
  progressText: document.getElementById("progress-text"),
  start: document.getElementById("start-btn"),
  cancel: document.getElementById("cancel-btn"),
  resume: document.getElementById("resume-btn"),
  errorsDetails: document.getElementById("errors-details"),
  errorsCount: document.getElementById("errors-count"),
  errorsList: document.getElementById("errors-list"),
};

function send(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (resp) => resolve(resp));
  });
}

function render(status) {
  const s = status?.state ?? "idle";
  const p = status?.progress ?? { listed: 0, fetched: 0, errored: 0 };
  const total = p.listed || 0;
  const done = p.fetched || 0;

  // Buttons
  const running = ["listing", "fetching", "zipping", "downloading"].includes(s);
  els.start.hidden = running;
  els.cancel.hidden = !running;
  els.resume.hidden = s !== "fetching" || running; // resume only when persisted as fetching but no active worker — rare in practice, harmless

  // Status text
  switch (s) {
    case "idle":
      els.status.textContent = "Ready.";
      break;
    case "listing":
      els.status.textContent = `Listing chats… (${total} so far)`;
      break;
    case "fetching":
      els.status.textContent = `Exporting chat ${done} of ${total}…`;
      break;
    case "zipping":
      els.status.textContent = "Building ZIP…";
      break;
    case "downloading":
      els.status.textContent = "Downloading…";
      break;
    case "done":
      els.status.textContent = `Done. Saved ${status.resultFilename ?? "ZIP"}.`;
      break;
    case "cancelled":
      els.status.textContent = `Cancelled. Saved ${done} of ${total}.`;
      break;
    case "errored":
      els.status.textContent = status.fatalError || "Export failed.";
      break;
  }

  // Progress bar
  if (s === "fetching" && total > 0) {
    els.progressBar.hidden = false;
    els.progressText.hidden = false;
    els.progressBar.value = done;
    els.progressBar.max = total;
    els.progressText.textContent = `${done} / ${total}`;
  } else if (s === "listing" || s === "zipping" || s === "downloading") {
    els.progressBar.hidden = false;
    els.progressBar.removeAttribute("value"); // indeterminate
    els.progressText.hidden = true;
  } else {
    els.progressBar.hidden = true;
    els.progressText.hidden = true;
  }

  // Errors
  const errs = status?.errors ?? [];
  if (errs.length === 0) {
    els.errorsDetails.hidden = true;
  } else {
    els.errorsDetails.hidden = false;
    els.errorsCount.textContent = String(errs.length);
    els.errorsList.innerHTML = "";
    for (const e of errs) {
      const li = document.createElement("li");
      li.textContent = `${e.conversationId.slice(0, 8)}: ${e.reason}`;
      els.errorsList.appendChild(li);
    }
  }
}

async function refresh() {
  const status = await send({ type: "getStatus" });
  render(status);
}

els.start.addEventListener("click", async () => {
  els.start.disabled = true;
  const resp = await send({ type: "startExport" });
  els.start.disabled = false;
  if (!resp?.ok) {
    els.status.textContent = resp?.error ?? "Failed to start.";
    return;
  }
  refresh();
});

els.cancel.addEventListener("click", async () => {
  await send({ type: "cancelExport" });
  refresh();
});

els.resume.addEventListener("click", async () => {
  // Resuming is just "startExport"; the orchestrator picks up persisted state.
  const resp = await send({ type: "startExport" });
  if (!resp?.ok) els.status.textContent = resp?.error ?? "Failed to resume.";
  refresh();
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "jobStatus") render(msg.status);
});

refresh();
setInterval(refresh, 500);
