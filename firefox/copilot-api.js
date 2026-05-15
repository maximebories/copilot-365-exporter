// Pure HTTP client for the Microsoft 365 Copilot chat API on m365.cloud.microsoft.
// No state, no DOM, no chrome.* APIs — safe to import from background.js or from Node/Vitest.

const BASE = "https://m365.cloud.microsoft";
const X_HOST_CONTEXT = JSON.stringify({
  clientPlatform: "web",
  hostName: "officeweb",
  appName: "SSR",
});

// The `deliveredSegments` field tells the server which time ranges of chat
// history the client already has. An EMPTY array means "I have nothing" and
// triggers a full delivery. The intuitive `[{1970..now}]` means "I'm fully
// synced, give me deltas only" — the opposite of what we want.
export function encodeInitialSyncState(_now = new Date()) {
  const inner = {
    deliveredSegments: [],
    sortOrder: 1,
    includeZeroLMST: true,
  };
  const innerB64 = btoa(JSON.stringify(inner));
  const outer = { IC3SyncState: innerB64 };
  return btoa(JSON.stringify(outer));
}

export function decodeSyncStateOuter(b64) {
  return JSON.parse(atob(b64));
}

export const INITIAL_SYNC_STATE = encodeInitialSyncState();

export function createApi({ fetch, sessionId }) {
  if (typeof fetch !== "function") throw new Error("createApi requires a fetch function");
  if (!sessionId) throw new Error("createApi requires a sessionId");

  // Note: the server does content negotiation on the Accept header. Without
  // `Accept: application/json` it returns the M365 Copilot HTML SPA shell with
  // status 200, which JSON.parse can't read. The web app sends it explicitly
  // and so must we.
  const commonHeaders = {
    "accept": "application/json",
    "x-session-id": sessionId,
    "x-host-context": X_HOST_CONTEXT,
    "origin": BASE,
  };

  // `knownChats` is the cumulative list of chat objects the client has
  // already received across previous pages. The server uses it (plus the
  // returned syncState) to compute the next delta. Without it, every call
  // returns the same first page (~18 most recent chats) and pagination stalls.
  async function listAllChatsPage(syncState, knownChats = []) {
    const res = await fetch(`${BASE}/chat/all`, {
      method: "POST",
      credentials: "include",
      headers: {
        ...commonHeaders,
        "content-type": "application/json",
        "x-route-id": "all-chat-history",
      },
      body: JSON.stringify({
        action: "GetConversationPageHistoryList",
        syncState,
        enableLastMessage: true,
        conversationHistoryFilter: null,
        state: { conversationPageHistoryList: { chats: knownChats } },
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const list = json?.store?.conversationPageHistoryList ?? {};
    return {
      chats: Array.isArray(list.chats) ? list.chats : [],
      nextSyncState: list.syncState ?? null,
    };
  }

  async function getConversation(conversationId) {
    const res = await fetch(`${BASE}/chat/conversation/${encodeURIComponent(conversationId)}`, {
      method: "GET",
      credentials: "include",
      headers: {
        ...commonHeaders,
        "x-route-id": "chat-history",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json?.store?.rawConversationResponse ?? null;
  }

  return { listAllChatsPage, getConversation };
}
