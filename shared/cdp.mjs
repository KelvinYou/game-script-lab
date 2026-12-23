// One Chrome DevTools Protocol client for every browser experiment (Node's built-in WebSocket, no npm deps).
// It combines what each game learned separately:
// - every call has a deadline (Lepak City P29: a background tab accepts the socket but never answers)
// - protocol errors reject instead of resolving undefined, and a closed socket fails every pending call (2048)
export const CDP_TIMEOUT_MS = 15000;

// Wrap a WebSocket (open or still connecting). send() resolves with the message's `result`.
export function cdpClient(ws, { timeoutMs = CDP_TIMEOUT_MS, hint = '' } = {}) {
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.addEventListener('message', e => {
    const msg = JSON.parse(e.data);
    if (msg.method) listeners.get(msg.method)?.(msg.params, msg.sessionId);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    msg.error ? p.reject(new Error(`${p.method}: ${msg.error.message}`)) : p.resolve(msg.result);
  });
  ws.addEventListener('close', () => {
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error(`CDP connection closed during ${p.method}`)); }
    pending.clear();
  });
  function send(method, params = {}, sessionId) {
    const i = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(i);
        reject(new Error(`CDP ${method} timed out after ${timeoutMs / 1000} s${hint ? `: ${hint}` : ''}`));
      }, timeoutMs);
      pending.set(i, { resolve, reject, method, timer });
      ws.send(JSON.stringify(sessionId ? { id: i, method, params, sessionId } : { id: i, method, params }));
    });
  }
  // Runtime.evaluate by value; a page-side exception becomes a thrown Error.
  async function evaluate(expression, { awaitPromise = false, sessionId } = {}) {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }, sessionId);
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'evaluate failed');
    return r?.result?.value;
  }
  // one handler per protocol event, e.g. on('Fetch.requestPaused', (params, sessionId) => ...)
  const on = (method, handler) => listeners.set(method, handler);
  return { ws, send, evaluate, on, close: () => ws.close() };
}

export async function openCdp(url, opts) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error(`CDP connect failed: ${url}`)), { once: true });
  });
  return cdpClient(ws, opts);
}
