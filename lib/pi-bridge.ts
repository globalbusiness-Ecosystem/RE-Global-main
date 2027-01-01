// Pi payment bridge. The registered Pi app page (the pinet.com address) frames this site and does the Pi sign-in and payments for it,
// because Pi only lets the page it knows do them. The host script is /pi-host-bridge.js. Outside that frame nothing here is used:
// the site signs in and pays by itself exactly as before.
//
// Safety: messages are accepted only from the exact host origin AND from the parent window, and are sent only to that origin.
// The server still approves, checks and completes every payment itself; the host only relays what the Pi sheet reports.

export const PI_HOST_ORIGINS = ['https://reglobalrealesta2370.pinet.com'] as const;
// The registered app page runs the App Studio build from a preview address of this exact shape; it changes with every new version.
const PREVIEW_HOST = /^https:\/\/demo-[a-z0-9]+\.vusercontent\.net$/;
export const BRIDGE_TAG = 're-pi-bridge';

export type BridgeUser = { uid: string; username: string };
export type BridgeAuth = { accessToken: string; user: BridgeUser; incomplete: unknown | null };
export type PiPaymentData = { amount: number; memo: string; metadata: Record<string, unknown> };
export type PiPaymentCallbacks = {
  onReadyForServerApproval: (paymentId: string) => void;
  onReadyForServerCompletion: (paymentId: string, txid: string) => void;
  onCancel: (paymentId: string) => void;
  onError: (error: Error, payment?: unknown) => void;
};

export const isHostOrigin = (origin: unknown): boolean => typeof origin === 'string' && ((PI_HOST_ORIGINS as readonly string[]).includes(origin) || PREVIEW_HOST.test(origin));

/** The address of the page that frames us, as the browser reports it (never as the page claims). Used only when it has the preview shape. */
function frameParentOrigin(): string {
  try {
    const a = (window.location as unknown as { ancestorOrigins?: ArrayLike<string> }).ancestorOrigins;
    if (a && a.length) return String(a[0]);
  } catch { /* not available */ }
  try { return document.referrer ? new URL(document.referrer).origin : ''; } catch { return ''; }
}
const hostTargets = (): string[] => {
  const p = frameParentOrigin();
  return PREVIEW_HOST.test(p) && !(PI_HOST_ORIGINS as readonly string[]).includes(p) ? [...PI_HOST_ORIGINS, p] : [...PI_HOST_ORIGINS];
};

export function isFramed(): boolean {
  try { return window.self !== window.top; } catch { return true; }
}

type Msg = Record<string, unknown>;
const fromHost = (ev: MessageEvent): Msg | null => {
  const d = ev.data as Msg | null;
  if (!d || typeof d !== 'object' || d[BRIDGE_TAG] !== 1 || typeof d.t !== 'string') return null;
  if (ev.source !== window.parent || !isHostOrigin(ev.origin)) return null;
  return d;
};
const toHost = (msg: Msg) => {
  for (const o of hostTargets()) {
    try { window.parent.postMessage({ ...msg, [BRIDGE_TAG]: 1 }, o); } catch { /* the host is not there */ }
  }
};
let seq = 0;
const nextId = () => `b${Date.now().toString(36)}${(seq++).toString(36)}`;

// TEMPORARY diagnostic (Phase 451): when this site is framed but the host page never answers, show on the screen who the parent is,
// so the exact host origin can be pinned. Remove once the bridge works. It only reads the page's own context and sends a harmless hello.
// Shown only when asked for with ?bridgedebug=1: other frames (Pi's own shell) have no host, and visitors must not see it.
function showBridgeDiagnostic() {
  try {
    if (typeof document === 'undefined' || !document.body) return;
    if (new URLSearchParams(window.location.search).get('bridgedebug') !== '1') return;
    const strays: string[] = [];
    const raw = (ev: MessageEvent) => {
      const d = ev.data as Msg | null;
      if (d && typeof d === 'object' && d[BRIDGE_TAG] === 1) strays.push(`${ev.origin}(${ev.source === window.parent ? 'parent' : ev.source === window.top ? 'top' : 'other'})`);
    };
    window.addEventListener('message', raw);
    const targets: Window[] = [];
    try { targets.push(window.parent); } catch { /* none */ }
    try { if (window.parent.parent && !targets.includes(window.parent.parent)) targets.push(window.parent.parent); } catch { /* none */ }
    try { if (window.top && !targets.includes(window.top)) targets.push(window.top); } catch { /* none */ }
    for (const w of targets) { try { w.postMessage({ t: 'hello', [BRIDGE_TAG]: 1 }, '*'); } catch { /* no access */ } }
    setTimeout(() => {
      window.removeEventListener('message', raw);
      const anc = (window.location as unknown as { ancestorOrigins?: ArrayLike<string> }).ancestorOrigins;
      const list = anc ? Array.from(anc).join(' , ') : 'n/a';
      let ref = ''; try { ref = document.referrer; } catch { /* blocked */ }
      const el = document.createElement('div');
      el.setAttribute('dir', 'ltr');
      el.style.cssText = 'position:fixed;left:8px;right:8px;bottom:70px;z-index:2147483647;background:#400;color:#fff;font:11px/1.4 monospace;padding:8px;border-radius:8px;word-break:break-all';
      el.textContent = `bridge: host did not answer | expected: ${PI_HOST_ORIGINS.join(',')} | ancestors: ${list} | referrer: ${ref || 'none'} | Pi: ${typeof (window as unknown as { Pi?: unknown }).Pi} | targets: ${targets.length} | parent=top: ${String(window.parent === window.top)} | replies: ${strays.join(',') || 'none'} (tap to close)`;
      el.onclick = () => el.remove();
      document.body.appendChild(el);
    }, 1500);
  } catch { /* diagnostic only */ }
}

let handshake: Promise<boolean> | null = null;
let failedAt = 0;
let active = false;
/** True once the host page answered. The first call asks the host; a missing host is not asked again for 30 seconds. */
export function ensureBridge(): Promise<boolean> {
  if (typeof window === 'undefined' || !isFramed()) return Promise.resolve(false);
  if (handshake && (active || Date.now() - failedAt < 30_000)) return handshake;
  handshake = new Promise<boolean>((resolve) => {
    let done = false;
    let iv: ReturnType<typeof setInterval>;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true; clearInterval(iv); clearTimeout(timer); window.removeEventListener('message', on);
      active = ok; if (!ok) { failedAt = Date.now(); showBridgeDiagnostic(); }
      resolve(ok);
    };
    const on = (ev: MessageEvent) => { const d = fromHost(ev); if (d && d.t === 'hello-ack') finish(true); };
    window.addEventListener('message', on);
    toHost({ t: 'hello' });
    iv = setInterval(() => toHost({ t: 'hello' }), 300);
    timer = setTimeout(() => finish(false), 2500);
  });
  return handshake;
}
export const bridgeActive = () => active;

/** Sign in through the host page. Resolves with the Pi access token and the user. */
export function bridgeAuthenticate(scopes: string[]): Promise<BridgeAuth> {
  return new Promise<BridgeAuth>((resolve, reject) => {
    const id = nextId();
    const timer = setTimeout(() => { window.removeEventListener('message', on); reject(new Error('Pi sign-in did not answer')); }, 90_000);
    const on = (ev: MessageEvent) => {
      const d = fromHost(ev);
      if (!d || d.t !== 'auth-result' || d.id !== id) return;
      clearTimeout(timer); window.removeEventListener('message', on);
      const user = d.user as BridgeUser | undefined;
      if (d.ok === true && typeof d.accessToken === 'string' && user && typeof user.username === 'string') {
        resolve({ accessToken: d.accessToken, user: { uid: String(user.uid ?? ''), username: user.username }, incomplete: d.incomplete ?? null });
      } else reject(new Error(typeof d.message === 'string' ? d.message : 'Pi sign-in failed'));
    };
    window.addEventListener('message', on);
    toHost({ t: 'auth', id, scopes });
  });
}

/** Pi.authenticate, through the host page when this site is framed by it. */
export async function piAuthenticate(scopes: string[], onIncomplete?: (payment: unknown) => void): Promise<{ accessToken: string; user: BridgeUser }> {
  if (await ensureBridge()) {
    const r = await bridgeAuthenticate(scopes);
    if (r.incomplete && onIncomplete) onIncomplete(r.incomplete);
    return { accessToken: r.accessToken, user: r.user };
  }
  return window.Pi.authenticate(scopes, onIncomplete as never) as Promise<{ accessToken: string; user: BridgeUser }>;
}

/** Pi.createPayment, through the host page when this site is framed by it. Same callbacks either way. */
export function piCreatePayment(data: PiPaymentData, cb: PiPaymentCallbacks): void {
  void ensureBridge().then((on) => {
    if (!on) {
      if (!window.Pi || typeof window.Pi.createPayment !== 'function') { cb.onError(new Error('Pi SDK unavailable')); return; }
      window.Pi.createPayment(data as never, cb as never);
      return;
    }
    const id = nextId();
    const stop = setTimeout(() => window.removeEventListener('message', onEvent), 30 * 60_000);
    const onEvent = (ev: MessageEvent) => {
      const d = fromHost(ev);
      if (!d || d.t !== 'pay-event' || d.id !== id) return;
      const paymentId = typeof d.paymentId === 'string' ? d.paymentId : '';
      switch (d.kind) {
        case 'approval': cb.onReadyForServerApproval(paymentId); break;
        case 'completion': cb.onReadyForServerCompletion(paymentId, typeof d.txid === 'string' ? d.txid : ''); clearTimeout(stop); window.removeEventListener('message', onEvent); break;
        case 'cancel': cb.onCancel(paymentId); clearTimeout(stop); window.removeEventListener('message', onEvent); break;
        case 'error': cb.onError(new Error(typeof d.message === 'string' ? d.message : 'Payment error'), paymentId ? { identifier: paymentId } : undefined); clearTimeout(stop); window.removeEventListener('message', onEvent); break;
      }
    };
    window.addEventListener('message', onEvent);
    toHost({ t: 'pay', id, data });
  });
}
