import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import { MAX_PAYEES, GATE_REASONS, admit, cleanEntries, cleanReason, normalizeAddress, partiesFrom } from '@/lib/wallet-gate';
import { GATE } from '@/lib/admin-panels-i18n';
import { groupOf } from '@/lib/admin-roles';

const read = (p: string) => readFileSync(p, 'utf8');
const G = (n: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey();
const buyer = { role: 'buyer', address: G(1) };
const pay = (n: number) => ({ role: 'payee', address: G(n) });

describe('the limits are the limits of the contract', () => {
  it('the payee limit and the two refusals are read from the Rust code', () => {
    const rs = read('contracts/deal/src/lib.rs');
    expect(rs).toContain(`pub const MAX_PAYEES: u32 = ${MAX_PAYEES};`);
    expect(rs).toContain('Error::SamePerson');
    expect(rs).toContain('Error::BadPayees');
  });
});

describe('addresses', () => {
  it('accepts a real key in any case and with spaces, and nothing else', () => {
    expect(normalizeAddress(` ${G(1).toLowerCase()} `)).toBe(G(1));
    for (const x of ['', 'G', G(1).slice(1), 'X' + G(1).slice(1), G(1) + 'A', null, 5, undefined, {}]) expect(normalizeAddress(x), String(x)).toBeNull();
  });
  it('cleans what was stored: drops bad and repeated addresses, keeps the first', () => {
    const out = cleanEntries([{ address: G(1), reason: ' a   b ', by: 'x', at: '2026-01-01' }, { address: G(1).toLowerCase(), reason: 'again' }, { address: 'nope' }, null, 5]);
    expect(out).toEqual([{ address: G(1), reason: 'a b', by: 'x', at: '2026-01-01' }]);
    expect(cleanEntries('x')).toEqual([]);
    expect(cleanReason('x'.repeat(500)).length).toBe(200);
  });
  it('reads the buyer box and the payee lines', () => {
    expect(partiesFrom(' A ', 'B\nC, D;  E\n')).toEqual([{ role: 'buyer', address: 'A' }, { role: 'payee', address: 'B' }, { role: 'payee', address: 'C' }, { role: 'payee', address: 'D' }, { role: 'payee', address: 'E' }]);
    expect(partiesFrom('', '')).toEqual([]);
  });
});

describe('the admission check', () => {
  it('lets a sound deal go ahead', () => { expect(admit([buyer, pay(2), pay(3)], [])).toEqual({ ok: true }); });
  it('names a blocked wallet, whoever it is and however it is written', () => {
    const list = [{ address: G(3) }];
    expect(admit([buyer, pay(2), { role: 'payee', address: G(3).toLowerCase() }], list)).toEqual({ ok: false, reasons: ['blocked'], blocked: [G(3)] });
    expect(admit([{ role: 'buyer', address: G(3) }, pay(2)], list)).toEqual({ ok: false, reasons: ['blocked'], blocked: [G(3)] });
  });
  it('says no when the list could not be read', () => {
    expect(admit([buyer, pay(2)], null)).toEqual({ ok: false, reasons: ['list_unavailable'], blocked: [] });
  });
  it('mirrors what the contract refuses', () => {
    expect(admit([pay(2)], [])).toMatchObject({ ok: false, reasons: ['no_buyer'] });
    expect(admit([buyer, buyer, pay(2)], [])).toMatchObject({ ok: false, reasons: expect.arrayContaining(['no_buyer', 'same_person']) });
    expect(admit([buyer], [])).toMatchObject({ ok: false, reasons: ['no_payees'] });
    expect(admit([buyer, pay(1)], [])).toMatchObject({ ok: false, reasons: ['same_person'] });
    expect(admit([buyer, pay(2), pay(2)], [])).toMatchObject({ ok: false, reasons: ['duplicate_payee'] });
    expect(admit([buyer, { role: 'payee', address: 'oops' }], [])).toMatchObject({ ok: false, reasons: ['bad_address'] });
    const nine = Array.from({ length: 9 }, (_, k) => pay(10 + k));
    expect(admit([buyer, ...nine], [])).toMatchObject({ ok: false, reasons: ['too_many'] });
    expect(admit([buyer, ...nine.slice(0, 8)], [])).toEqual({ ok: true });
  });
  it('lists the reasons in a fixed order, each once', () => {
    const r = admit([{ role: 'payee', address: 'bad' }, pay(2), pay(2)], null);
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.reasons).toEqual(GATE_REASONS.filter((x) => r.reasons.includes(x))); expect(new Set(r.reasons).size).toBe(r.reasons.length); }
  });
});

describe('the route, the store and the screen', () => {
  it('the route is owner only, guarded on both methods, logs every change and sends nothing to the chain', () => {
    expect(groupOf('/api/admin/wallet-blocklist')).toBe('owner');
    const r = read('app/api/admin/wallet-blocklist/route.ts');
    expect((r.match(/isAdminRequest\(req\)/g) ?? []).length).toBe(2);
    expect(r).toContain("logAdmin('walletblock.add'"); expect(r).toContain("logAdmin('walletblock.remove'");
    expect(r).toContain('isRealAddress'); expect(r).not.toMatch(/sendTransaction|signTransaction|Keypair/);
  });
  it('the store reads fail closed and changes the list in one transaction', () => {
    const s = read('lib/wallet-blocklist-server.ts');
    expect(s).toContain('runTransaction'); expect(s).toContain("status: 503"); expect(s).toContain("code: 'wallet_blocked'");
    expect(s).toMatch(/catch \{ return null; \}/);
  });
  it('is a tab of the escrow section and asks before it unblocks', () => {
    expect(read('components/admin/escrow-tab.tsx')).toContain('<WalletGatePanel onUnauthorized={u} />');
    const p = read('components/admin/wallet-gate-panel.tsx');
    expect(p).toContain('window.confirm'); expect(p).toContain("'/api/admin/wallet-blocklist'");
  });
  it('every word exists in both languages and every reason has its text', () => {
    for (const [k, w] of Object.entries(GATE)) { expect(w.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(w.en), k).toBe(false); }
    for (const r of GATE_REASONS) expect((GATE as Record<string, unknown>)[`r_${r}`], r).toBeTruthy();
  });
});
