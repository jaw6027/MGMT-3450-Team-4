import {
  outlookConfigured, prepareOutlook, connectedOutlook, connectOutlook,
  disconnectOutlook, loadOutlookHistory, loadOutlookMessage,
} from "./outlook-mail.js";

function outlookLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && [
      "outlook.live.com", "outlook.office.com", "outlook.office365.com", "outlook.cloud.microsoft",
    ].includes(url.hostname) ? url.href : "";
  } catch {
    return "";
  }
}

export function mountOutlook(panel, addresses, escape) {
  const profile = addresses !== null;
  panel.innerHTML = `
    <div class="detail-actions outlook-actions">
      <button type="button" class="button secondary" data-outlook="connect" disabled>Connect Outlook</button>
      <button type="button" class="button secondary" data-outlook="disconnect" hidden>Disconnect Outlook</button>
      <button type="button" class="button secondary" data-outlook="refresh" hidden>Refresh emails</button>
    </div>
    <p class="help-text" data-outlook-status role="status" aria-live="polite"></p>
    <div data-outlook-history></div>`;
  const controls = (action) => panel.querySelector(`[data-outlook="${action}"]`);
  const connect = controls("connect");
  const disconnect = controls("disconnect");
  const refresh = controls("refresh");
  const status = panel.querySelector("[data-outlook-status]");
  const history = panel.querySelector("[data-outlook-history]");
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let mailRequest;
  let fingerprint = "";
  let timer;

  function setBusy(busy) {
    connect.disabled = busy || !outlookConfigured;
    disconnect.disabled = busy;
    refresh.disabled = busy;
  }

  function updateControls() {
    const username = connectedOutlook();
    connect.textContent = username ? "Reconnect Outlook" : "Connect Outlook";
    disconnect.hidden = !username;
    refresh.hidden = !(username && profile && addresses.length);
  }

  async function refreshHistory() {
    if (!connectedOutlook() || !profile || !addresses.length || mailRequest?.signal.aborted === false) return;
    mailRequest = new AbortController();
    const current = mailRequest;
    refresh.disabled = true;
    if (!history.childElementCount) status.textContent = "Looking up matching Outlook emails…";
    try {
      const { messages, limited } = await loadOutlookHistory(addresses, current.signal);
      if (current.signal.aborted || signal.aborted) return;
      const updated = JSON.stringify(messages.map((item) => [item.id, item.lastModifiedDateTime]));
      if (fingerprint !== updated) {
        fingerprint = updated;
        history.innerHTML = messages.map((message) => {
          const link = outlookLink(message.webLink);
          const date = Date.parse(message.sentDateTime || message.receivedDateTime);
          const label = Number.isFinite(date) ? new Date(date).toLocaleString() : "";
          const from = message.from?.emailAddress?.address;
          return `<details class="outlook-message" data-message="${escape(message.id)}">
            <summary><strong>${escape(message.subject || "(No subject)")}</strong>
              <small>${escape([message.direction, label, from && `From ${from}`].filter(Boolean).join(" · "))}</small>
            </summary>
            <p data-message-body></p>
            ${link ? `<a class="external-link" href="${escape(link)}" target="_blank" rel="noopener noreferrer">Open in Outlook ↗</a>` : ""}
          </details>`;
        }).join("");
      }
      const count = messages.length === 1 ? "1 matching email" : `${messages.length} matching emails`;
      status.textContent = limited
        ? `${count}. Outlook limits each address search to the latest 1,000 results.`
        : messages.length ? count : "No emails match the saved contact addresses.";
    } catch (error) {
      if (!current.signal.aborted && !signal.aborted) status.textContent = error.message;
    } finally {
      if (mailRequest === current) {
        mailRequest = undefined;
        refresh.disabled = false;
      }
    }
  }

  function showConnection() {
    updateControls();
    if (!connectedOutlook()) {
      status.textContent = "Sign in with Microsoft to see sent and received emails that match saved contact addresses.";
    } else if (!profile) {
      status.textContent = `Connected as ${connectedOutlook()}. Open a company profile to see matching emails.`;
    } else if (!addresses.length) {
      status.textContent = "Add a contact email to this company to find its Outlook messages.";
    } else {
      refreshHistory();
    }
  }

  connect.addEventListener("click", async () => {
    mailRequest?.abort();
    fingerprint = "";
    history.replaceChildren();
    status.textContent = "Finish signing in on Microsoft’s page.";
    setBusy(true);
    try {
      await connectOutlook();
      if (!signal.aborted) showConnection();
    } catch (error) {
      if (signal.aborted) return;
      status.textContent = ["popup_window_error", "block_nested_popups"].includes(error.errorCode)
        ? "Allow pop-ups for this dashboard, then try again."
        : "Microsoft sign-in did not complete. Try again, or ask your Microsoft administrator if approval was required.";
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }, { signal });

  disconnect.addEventListener("click", async () => {
    mailRequest?.abort();
    fingerprint = "";
    history.replaceChildren();
    setBusy(true);
    try {
      await disconnectOutlook();
      if (!signal.aborted) showConnection();
    } catch {
      if (!signal.aborted) {
        updateControls();
        status.textContent = "Outlook disconnected for this view. Close this tab to clear its sign-in session.";
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }, { signal });

  refresh.addEventListener("click", refreshHistory, { signal });
  history.addEventListener("toggle", async (event) => {
    const row = event.target;
    if (!row.open || row.dataset.loaded || !row.dataset.message) return;
    const body = row.querySelector("[data-message-body]");
    row.dataset.loaded = "true";
    body.textContent = "Loading email…";
    try {
      body.textContent = await loadOutlookMessage(row.dataset.message, signal);
    } catch (error) {
      if (!signal.aborted) {
        body.textContent = error.message;
        delete row.dataset.loaded;
      }
    }
  }, { capture: true, signal });

  if (outlookConfigured) {
    status.textContent = "Loading Microsoft sign-in…";
    prepareOutlook().then(() => {
      if (signal.aborted) return;
      setBusy(false);
      showConnection();
      if (profile && addresses.length) {
        timer = setInterval(() => {
          if (!document.hidden) refreshHistory();
        }, 60_000);
      }
    }).catch(() => {
      if (!signal.aborted) status.textContent = "Microsoft sign-in could not load. Close this window and try again.";
    });
  } else {
    status.textContent = "Outlook connection is pending Microsoft app setup.";
  }

  return () => {
    lifetime.abort();
    mailRequest?.abort();
    clearInterval(timer);
    panel.replaceChildren();
  };
}
