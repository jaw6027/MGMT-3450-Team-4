globalThis.msalRedirectBridge.broadcastResponseToMainFrame().catch(() => {
  document.querySelector("p").textContent =
    "Microsoft sign-in could not be completed. Close this window and try again from the dashboard.";
});
