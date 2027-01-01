import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (f: string) => readFileSync(f, 'utf8');
const HOST = 'https://reglobalrealesta2370.pinet.com';
const CHILD = 'https://re-global-main.vercel.app';
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---- the host side: public/pi-host-bridge.js, run in a fake page ----
function hostPage(pi: Record<string, unknown> | null) {
  const posts: { msg: any; origin: string }[] = [];
  const frame = { postMessage: (msg: unknown, origin: string) => posts.push({ msg: msg as any, origin }) };
  const stranger = { postMessage: vi.fn() };
  let handler: (e: unknown) => void = () => undefined;
  const win: Record<string, unknown> = { addEventListener: (_: string, f: (e: unknown) => void) => { handler = f; }, ...(pi ? { Pi: pi } : {}) };
  const doc = { getElementsByTagName: () => [{ contentWindow: frame }] };
  vm.runInNewContext(read('public/pi-host-bridge.js'), { window: win, document: doc });
  const send = (data: unknown, origin = CHILD, source: unknown = frame) => handler({ data, origin, source });
  return { posts, send, frame, stranger };
}
const m = (t: string, extra: Record<string, unknown> = {}) => ({ 're-pi-bridge': 1, t, ...extra });

describe('pi host script', () => {
  it('answers only the platform origin and only from an iframe of its own page', async () => {
    const h = hostPage({});
    h.send(m('hello'), 'https://evil.example');
    h.send(m('hello'), CHILD, h.stranger);
    h.send({ t: 'hello' });
    h.send(null);
    await tick();
    expect(h.posts).toHaveLength(0);
    h.send(m('hello'));
    expect(h.posts).toHaveLength(1);
    expect(h.posts[0].origin).toBe(CHILD);
    expect(h.posts[0].msg).toMatchObject({ t: 'hello-ack', 're-pi-bridge': 1 });
  });

  it('signs in with the allowed scopes only and sends the token back to the platform origin only', async () => {
    const authenticate = vi.fn(async (_s: string[], onIncomplete: (p: unknown) => void) => { onIncomplete({ identifier: 'p1' }); return { accessToken: 'tok', user: { uid: 'u1', username: 'ali' } }; });
    const h = hostPage({ authenticate });
    h.send(m('auth', { id: 'a1', scopes: ['payments', 'username'] }));
    await tick();
    expect(h.posts.at(-1)!.origin).toBe(CHILD);
    expect(h.posts.at(-1)!.msg).toMatchObject({ t: 'auth-result', id: 'a1', ok: true, accessToken: 'tok', user: { uid: 'u1', username: 'ali' }, incomplete: { identifier: 'p1' } });
    h.send(m('auth', { id: 'a2', scopes: ['wallet_address'] }));
    h.send(m('auth', { id: 'a3', scopes: [] }));
    await tick();
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(h.posts.filter((p) => p.msg.t === 'auth-result' && p.msg.ok === false)).toHaveLength(2);
  });

  it('relays the payment steps and refuses a bad request', async () => {
    let cb: any;
    const createPayment = vi.fn((_d: unknown, c: unknown) => { cb = c; });
    const h = hostPage({ createPayment });
    h.send(m('pay', { id: 'x1', data: { amount: 0.01, memo: 'Share', metadata: { propertyId: 'p' } } }));
    await tick();
    expect(createPayment).toHaveBeenCalledTimes(1);
    cb.onReadyForServerApproval('pay1');
    cb.onReadyForServerCompletion('pay1', 'tx1');
    cb.onCancel('pay2');
    cb.onError(new Error('boom'), { identifier: 'pay3' });
    const kinds = h.posts.filter((p) => p.msg.t === 'pay-event').map((p) => [p.msg.kind, p.msg.paymentId ?? '', p.msg.txid ?? '']);
    expect(kinds).toEqual([['approval', 'pay1', ''], ['completion', 'pay1', 'tx1'], ['cancel', 'pay2', ''], ['error', 'pay3', '']]);
    for (const bad of [{ amount: 0 }, { amount: -1 }, { amount: 'abc' }, { amount: 1e12 }, null]) h.send(m('pay', { id: 'bad', data: bad }));
    await tick();
    expect(createPayment).toHaveBeenCalledTimes(1);
    expect(h.posts.filter((p) => p.msg.id === 'bad' && p.msg.kind === 'error')).toHaveLength(5);
  });

  it('starts the Pi SDK once if it was not started yet, then retries', async () => {
    let first = true;
    const init = vi.fn();
    const createPayment = vi.fn(() => { if (first) { first = false; throw new Error('Pi Network SDK was not initialized. Call init() before any other method'); } });
    const h = hostPage({ createPayment, init });
    h.send(m('pay', { id: 'r1', data: { amount: 1, memo: 'm', metadata: {} } }));
    await tick(); await tick();
    expect(init).toHaveBeenCalledTimes(1);
    expect(createPayment).toHaveBeenCalledTimes(2);
  });
});

// ---- the platform side: lib/pi-bridge.ts, in a fake framed page ----
type L = (e: unknown) => void;
function framedWindow(opts: { hostAnswers: boolean }) {
  const listeners = new Set<L>();
  const sent: { msg: any; origin: string }[] = [];
  const parent: Record<string, unknown> = {};
  const piCreate = vi.fn();
  const win: Record<string, unknown> = {
    parent,
    top: parent,
    addEventListener: (_: string, f: L) => listeners.add(f),
    removeEventListener: (_: string, f: L) => listeners.delete(f),
    Pi: { createPayment: piCreate, authenticate: vi.fn(async () => ({ accessToken: 'direct', user: { uid: 'd', username: 'direct' } })) },
  };
  win.self = win;
  const deliver = (data: unknown, origin = HOST, source: unknown = parent) => [...listeners].forEach((f) => f({ data, origin, source }));
  parent.postMessage = (msg: any, origin: string) => {
    sent.push({ msg, origin });
    if (opts.hostAnswers && msg.t === 'hello') queueMicrotask(() => deliver(m('hello-ack')));
  };
  vi.stubGlobal('window', win);
  return { win, sent, deliver, piCreate, parent };
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });

describe('pi bridge, platform side', () => {
  it('does nothing outside the Pi host frame: the site pays by itself', async () => {
    const w = framedWindow({ hostAnswers: false });
    w.win.top = w.win; // not framed
    const b = await import('@/lib/pi-bridge');
    expect(await b.ensureBridge()).toBe(false);
    const cb = { onReadyForServerApproval: vi.fn(), onReadyForServerCompletion: vi.fn(), onCancel: vi.fn(), onError: vi.fn() };
    b.piCreatePayment({ amount: 1, memo: 'm', metadata: {} }, cb);
    await tick();
    expect(w.piCreate).toHaveBeenCalledTimes(1);
    expect(w.sent).toHaveLength(0);
  });

  it('asks the host to pay, passes its steps on, and ignores any other sender', async () => {
    const w = framedWindow({ hostAnswers: true });
    const b = await import('@/lib/pi-bridge');
    expect(await b.ensureBridge()).toBe(true);
    const cb = { onReadyForServerApproval: vi.fn(), onReadyForServerCompletion: vi.fn(), onCancel: vi.fn(), onError: vi.fn() };
    b.piCreatePayment({ amount: 0.01, memo: 'Share', metadata: { propertyId: 'p' } }, cb);
    await tick();
    const pay = w.sent.find((s) => s.msg.t === 'pay')!;
    expect(pay.origin).toBe(HOST);
    expect(w.piCreate).not.toHaveBeenCalled();
    const id = pay.msg.id;
    w.deliver(m('pay-event', { id, kind: 'approval', paymentId: 'X' }), 'https://evil.example');
    w.deliver(m('pay-event', { id, kind: 'approval', paymentId: 'X' }), HOST, {});
    w.deliver(m('pay-event', { id: 'other', kind: 'approval', paymentId: 'X' }));
    expect(cb.onReadyForServerApproval).not.toHaveBeenCalled();
    w.deliver(m('pay-event', { id, kind: 'approval', paymentId: 'pay1' }));
    w.deliver(m('pay-event', { id, kind: 'completion', paymentId: 'pay1', txid: 'tx9' }));
    expect(cb.onReadyForServerApproval).toHaveBeenCalledWith('pay1');
    expect(cb.onReadyForServerCompletion).toHaveBeenCalledWith('pay1', 'tx9');
    w.deliver(m('pay-event', { id, kind: 'cancel', paymentId: 'late' }));
    expect(cb.onCancel).not.toHaveBeenCalled(); // finished: no more listening
  });

  it('signs in through the host and hands over an unfinished payment', async () => {
    const w = framedWindow({ hostAnswers: true });
    const b = await import('@/lib/pi-bridge');
    const incomplete = vi.fn();
    const p = b.piAuthenticate(['payments', 'username'], incomplete);
    await tick(); await tick();
    const req = w.sent.find((s) => s.msg.t === 'auth')!;
    expect(req.origin).toBe(HOST);
    w.deliver(m('auth-result', { id: req.msg.id, ok: true, accessToken: 'tok', user: { uid: 'u', username: 'sam' }, incomplete: { identifier: 'old' } }));
    expect(await p).toEqual({ accessToken: 'tok', user: { uid: 'u', username: 'sam' } });
    expect(incomplete).toHaveBeenCalledWith({ identifier: 'old' });
  });

  it('falls back to the normal Pi SDK when the host does not answer', async () => {
    vi.useFakeTimers();
    const w = framedWindow({ hostAnswers: false });
    const b = await import('@/lib/pi-bridge');
    const p = b.ensureBridge();
    await vi.advanceTimersByTimeAsync(2600);
    expect(await p).toBe(false);
    expect(b.bridgeActive()).toBe(false);
    expect(w.sent.every((s) => s.origin === HOST || s.origin === 'https://demo-kzmgd916k4lpqcdfeet2.vusercontent.net')).toBe(true);
  });

  it('only trusts the exact host address', async () => {
    const b = await import('@/lib/pi-bridge');
    expect(b.isHostOrigin(HOST)).toBe(true);
    expect(b.isHostOrigin('https://demo-abc123xyz.vusercontent.net')).toBe(true);
    for (const o of ['https://evil.vusercontent.net', 'http://demo-abc.vusercontent.net', 'https://demo-abc.vusercontent.net.evil.com', 'https://demo-abc.evil.net', 'https://vusercontent.net']) expect(b.isHostOrigin(o)).toBe(false);
    for (const o of ['https://evil.pinet.com', 'http://reglobalrealesta2370.pinet.com', `${HOST}.evil.com`, 'https://re-global-main.vercel.app', '', undefined, null]) expect(b.isHostOrigin(o)).toBe(false);
  });
});

describe('wiring', () => {
  it('sign-in and both payment buttons go through the bridge', () => {
    const ctx = read('contexts/pi-auth-context.tsx');
    expect(ctx).toContain('ensureBridge');
    expect(ctx).toContain('bridgeAuthenticate');
    expect(read('components/unified-payment-button.tsx')).toContain('piCreatePayment(');
    expect(read('components/unified-payment-button.tsx')).not.toMatch(/window\.Pi\.createPayment\(/);
    expect(read('components/simple-pi-payment-button.tsx')).toContain('piCreatePayment(');
    expect(read('components/simple-pi-payment-button.tsx')).toContain('piAuthenticate(');
  });
  it('the site may be framed by the pinet.com host', () => {
    expect(read('next.config.mjs')).toContain('frame-ancestors');
    expect(read('next.config.mjs')).toContain('https://*.pinet.com');
    expect(read('next.config.mjs')).toContain('https://*.vusercontent.net');
  });
});

describe('pi host script loaded twice', () => {
  it('listens once, so a payment can never start twice', () => {
    let listeners = 0;
    const win: Record<string, unknown> = { addEventListener: () => { listeners++; }, Pi: {} };
    const doc = { getElementsByTagName: () => [] };
    for (let i = 0; i < 2; i++) vm.runInNewContext(read('public/pi-host-bridge.js'), { window: win, document: doc });
    expect(listeners).toBe(1);
  });
});

describe('bridge diagnostic', () => {
  it('stays hidden unless it is asked for in the address', () => {
    expect(readFileSync('lib/pi-bridge.ts', 'utf8')).toContain("get('bridgedebug') !== '1') return;");
  });
});
