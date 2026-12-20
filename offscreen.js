let sandboxReady = false;
const pendingRequests = {};
let reqId = 0;

const sandbox = document.createElement('iframe');
sandbox.src = 'sandbox.html';
sandbox.style.display = 'none';

window.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'sandbox-ready') {
    sandboxReady = true;
    chrome.runtime.sendMessage({ type: 'offscreen-ready' }).catch(() => {});
    return;
  }

  if (msg.id && pendingRequests[msg.id]) {
    const req = pendingRequests[msg.id];

    if (msg.type === 'progress') {
      chrome.runtime.sendMessage({ target: 'popup', type: 'ai-progress', message: msg.message }).catch(() => {});
    } else if (msg.type === 'result') {
      req.resolve(msg.result);
      delete pendingRequests[msg.id];
    } else if (msg.type === 'error') {
      req.reject(new Error(msg.error));
      delete pendingRequests[msg.id];
    }
  }
});

document.addEventListener('DOMContentLoaded', () => {
  document.body.appendChild(sandbox);
});

function sendToSandbox(action, data) {
  return new Promise((resolve, reject) => {
    const id = ++reqId;
    pendingRequests[id] = { resolve, reject };
    sandbox.contentWindow.postMessage({ id, action, data }, '*');
    setTimeout(() => {
      if (pendingRequests[id]) {
        delete pendingRequests[id];
        reject(new Error('AI request timed out (3 min)'));
      }
    }, 180000);
  });
}

async function waitForSandbox(maxWait = 30000) {
  if (sandboxReady) return true;
  const start = Date.now();
  while (Date.now() - start < maxWait) {
    if (sandboxReady) return true;
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.target !== 'offscreen') return;

  if (msg.action === 'ai-status') {
    sendResponse({ ok: true, status: sandboxReady ? 'ready' : 'loading' });
    return;
  }

  if (msg.action === 'ai-categorize' || msg.action === 'ai-search') {
    (async () => {
      try {
        const ready = await waitForSandbox();
        if (!ready) {
          sendResponse({ ok: false, error: 'AI sandbox failed to load. Try reloading the extension.' });
          return;
        }
        const sandboxAction = msg.action === 'ai-categorize' ? 'categorize' : 'search';
        const result = await sendToSandbox(sandboxAction, msg.data);
        sendResponse({ ok: true, result });
      } catch (e) {
        sendResponse({ ok: false, error: 'Sandbox: ' + e.message });
      }
    })();
    return true;
  }
});
