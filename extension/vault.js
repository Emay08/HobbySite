// Runs on the Vault's own pages. Tells the page the extension is installed, and passes
// "look these cards up on Cardhoarder" requests from the page to the extension, and the
// answers back, one card at a time.
(function () {
  document.documentElement.dataset.vaultCardhoarder = '1';
  let port = null;
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const msg = ev.data || {};
    if (msg.type !== 'vault-cardhoarder-request' || !Array.isArray(msg.names)) return;
    if (port) port.disconnect();
    port = chrome.runtime.connect({ name: 'cardhoarder' });
    port.onMessage.addListener((m) => window.postMessage({ ...m, type: 'vault-cardhoarder-' + m.kind }, location.origin));
    port.onDisconnect.addListener(() => (port = null));
    port.postMessage({ names: msg.names.slice(0, 200).map((n) => String(n).slice(0, 150)) });
  });
  window.postMessage({ type: 'vault-cardhoarder-ready' }, location.origin);
})();
