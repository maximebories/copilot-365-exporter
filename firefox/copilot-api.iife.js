// Classic-script wrapper around copilot-api.js for the MV3 service worker.
// The original ESM file is kept as-is so Vitest can import it.
//
// This file is loaded via importScripts in background.js and exposes the same
// public API on self.CopilotApi.
(function () {
  const BASE = "https://m365.cloud.microsoft";
  const X_HOST_CONTEXT = JSON.stringify({
    clientPlatform: "web",
    hostName: "officeweb",
    appName: "SSR",
  });

  // Empty `deliveredSegments` means "client has nothing yet" → full delivery.
  // A populated [{1970..now}] segment would mean "fully synced, deltas only".
  function encodeInitialSyncState() {
    const inner = {
      deliveredSegments: [],
      sortOrder: 1,
      includeZeroLMST: true,
    };
    return btoa(JSON.stringify({ IC3SyncState: btoa(JSON.stringify(inner)) }));
  }

  function createApi(opts) {
    const fetch = opts.fetch;
    const sessionId = opts.sessionId;
    // Server does content negotiation; without `Accept: application/json` it
    // returns the M365 Copilot HTML SPA shell (status 200). Must be set.
    const commonHeaders = {
      "accept": "application/json",
      "x-session-id": sessionId,
      "x-host-context": X_HOST_CONTEXT,
      "origin": BASE,
    };

    // knownChats = cumulative chats already received. Server uses it (with
    // the returned syncState) to compute deltas. Without it, pagination stalls
    // on the first page.
    async function listAllChatsPage(syncState, knownChats) {
      knownChats = knownChats || [];
      const res = await fetch(BASE + "/chat/all", {
        method: "POST",
        credentials: "include",
        headers: { ...commonHeaders, "content-type": "application/json", "x-route-id": "all-chat-history" },
        body: JSON.stringify({
          action: "GetConversationPageHistoryList",
          syncState,
          enableLastMessage: true,
          conversationHistoryFilter: null,
          state: { conversationPageHistoryList: { chats: knownChats } },
        }),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      const list = (json && json.store && json.store.conversationPageHistoryList) || {};
      return {
        chats: Array.isArray(list.chats) ? list.chats : [],
        nextSyncState: list.syncState || null,
      };
    }

    async function getConversation(id) {
      const res = await fetch(BASE + "/chat/conversation/" + encodeURIComponent(id), {
        method: "GET",
        credentials: "include",
        headers: { ...commonHeaders, "x-route-id": "chat-history" },
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      return (json && json.store && json.store.rawConversationResponse) || null;
    }

    return { listAllChatsPage, getConversation };
  }

  self.CopilotApi = { createApi, encodeInitialSyncState, INITIAL_SYNC_STATE: encodeInitialSyncState() };
})();
