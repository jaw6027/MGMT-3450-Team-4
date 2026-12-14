import { outlookClientId } from "./outlook-config.js";

const graph = "https://graph.microsoft.com";
const scopes = ["Mail.Read"];
const fields = [
  "id", "internetMessageId", "subject", "from", "sender", "toRecipients",
  "ccRecipients", "bccRecipients", "sentDateTime", "receivedDateTime",
  "lastModifiedDateTime", "isDraft", "webLink",
].join(",");
const request = { scopes };

export const outlookConfigured = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(outlookClientId);
let client;
let clientReady;
let account;

export function prepareOutlook() {
  if (!outlookConfigured) return Promise.resolve();
  if (!clientReady) {
    clientReady = import("./vendor/msal-browser.min.js").then(async () => {
      client = new globalThis.msal.PublicClientApplication({
        auth: {
          clientId: outlookClientId,
          authority: "https://login.microsoftonline.com/common",
          redirectUri: new URL("../outlook-auth.html", import.meta.url).href,
        },
        cache: { cacheLocation: "sessionStorage" },
        system: { allowPlatformBroker: false },
      });
      await client.initialize();
      account = client.getActiveAccount();
    }).catch((error) => {
      clientReady = undefined;
      throw error;
    });
  }
  return clientReady;
}

export function connectedOutlook() {
  return account ? account.username || "Microsoft account" : "";
}

export async function connectOutlook() {
  await prepareOutlook();
  const result = await client.loginPopup({ ...request, prompt: "select_account" });
  account = result.account;
  client.setActiveAccount(account);
}

export async function disconnectOutlook() {
  const previous = account;
  account = undefined;
  client.setActiveAccount(null);
  if (previous) await client.clearCache({ account: previous });
}

async function graphToken() {
  if (!account) throw new Error("Connect Outlook to see matching emails.");
  try {
    return (await client.acquireTokenSilent({ ...request, account })).accessToken;
  } catch (error) {
    if (error instanceof globalThis.msal.InteractionRequiredAuthError) {
      throw new Error("Microsoft needs you to sign in again. Select Reconnect Outlook.");
    }
    throw new Error("Microsoft sign-in could not be refreshed. Try reconnecting Outlook.");
  }
}

async function graphRequest(value, token, signal, prefer) {
  const url = new URL(value, graph);
  if (url.origin !== graph || !url.pathname.startsWith("/v1.0/me/messages")) {
    throw new Error("Outlook returned an invalid message link.");
  }
  const headers = { Authorization: `Bearer ${token}`, Prefer: prefer };
  const response = await fetch(url, { headers, signal, redirect: "error", cache: "no-store" });
  if (response.status === 429) throw new Error("Outlook is busy. Try again in a minute.");
  if (response.status === 401 || response.status === 403) {
    throw new Error("Outlook did not grant mail access. Try reconnecting or check with your Microsoft administrator.");
  }
  if (!response.ok) throw new Error("Outlook mail is temporarily unavailable. Try again.");
  return response.json();
}

function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function outlookAddresses(values) {
  return Array.from(new Set(values.map(normalizeEmail).filter((value) =>
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z0-9-]+$/i.test(value),
  )));
}

export async function loadOutlookHistory(addresses, signal) {
  const token = await graphToken();
  const history = new Map();
  const matching = new Set(addresses);
  let limited = false;
  for (const address of addresses) {
    signal?.throwIfAborted();
    const query = new URLSearchParams({ $search: `"participants:${address}"`, $select: fields, $top: "100" });
    let next = `/v1.0/me/messages?${query}`;
    let scanned = 0;
    const pages = new Set();
    while (next && !pages.has(next)) {
      pages.add(next);
      const data = await graphRequest(next, token, signal, 'IdType="ImmutableId"');
      for (const message of data.value) {
        const from = normalizeEmail(message.from?.emailAddress?.address);
        const sender = normalizeEmail(message.sender?.emailAddress?.address);
        const recipients = [message.toRecipients, message.ccRecipients, message.bccRecipients]
          .flatMap((items) => (items ?? []).map((item) => normalizeEmail(item.emailAddress?.address)));
        const received = matching.has(from) || matching.has(sender);
        const sent = recipients.some((recipient) => matching.has(recipient));
        if (message.id && !message.isDraft && (received || sent)) {
          const key = message.internetMessageId || message.id;
          if (!history.has(key)) {
            history.set(key, { ...message, direction: received ? "Received" : "Sent" });
          }
        }
      }
      scanned += data.value.length;
      next = data["@odata.nextLink"];
    }
    if (scanned >= 1000) limited = true;
  }
  const date = (message) => Date.parse(message.sentDateTime || message.receivedDateTime) || 0;
  return { messages: [...history.values()].sort((a, b) => date(b) - date(a)), limited };
}

export async function loadOutlookMessage(id, signal) {
  const token = await graphToken();
  const message = await graphRequest(
    `/v1.0/me/messages/${encodeURIComponent(id)}?$select=body`,
    token, signal, 'IdType="ImmutableId", outlook.body-content-type="text"',
  );
  if (message.body?.contentType?.toLowerCase() !== "text") {
    throw new Error("Open this message in Outlook to read it.");
  }
  return message.body.content;
}
