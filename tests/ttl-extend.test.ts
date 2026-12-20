import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Account, Asset, Keypair, Operation, SorobanDataBuilder, StrKey, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { INCLUSION_FEE, PASSPHRASE, REASONS, footprintOf, inspectExtend, unpricedExtend } from '@/lib/ttl-extend';
import { LEDGERS_PER_DAY } from '@/lib/ttl';
import { TTX } from '@/lib/admin-panels-i18n';
import { pathKey, pathLabel, pathRisk } from '@/lib/audit-paths';
import { rowTitle } from '@/lib/audit-labels';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const NOW = 1_800_000_000;
const C = StrKey.encodeContract(Buffer.alloc(32, 7));
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 9));
const WASM = 'ab'.repeat(32);
const kp = Keypair.random();
const sign = (tx: { sign: (k: Keypair) => void; toXDR: () => string }, k: Keypair = kp) => { tx.sign(k); return tx.toXDR(); };

type Opts = { keys?: xdr.LedgerKey[]; rw?: xdr.LedgerKey[]; extendTo?: number; fee?: number; maxTime?: number; pay?: boolean };
const make = (o: Opts = {}) => {
  const data = new SorobanDataBuilder().setReadOnly(o.keys ?? footprintOf(C, WASM)).setReadWrite(o.rw ?? []).setResourceFee(o.fee ?? 5000).build();
  const b = new TransactionBuilder(new Account(kp.publicKey(), '41'), { fee: INCLUSION_FEE, networkPassphrase: PASSPHRASE }).setSorobanData(data);
  b.addOperation(o.pay ? Operation.payment({ destination: kp.publicKey(), asset: Asset.native(), amount: '1' }) : Operation.extendFootprintTtl({ extendTo: o.extendTo ?? 30 * LEDGERS_PER_DAY }));
  return b.setTimebounds(0, o.maxTime ?? NOW + 600).build();
};
const why = (x: string, allowed = [C]) => { const r = inspectExtend(x, allowed, NOW); return r.ok ? 'ok' : r.reason; };

describe('building the request', () => {
  it('keeps the contract and its code alive, unsigned, with a short life and the right sequence', () => {
    const tx = unpricedExtend(kp.publicKey(), '41', C, WASM, 30, NOW);
    expect(tx.signatures).toHaveLength(0);
    expect(tx.sequence).toBe('42'); // current 41, the builder adds one itself
    expect(tx.operations.map((o) => o.type)).toEqual(['extendFootprintTtl']);
    expect(Number(tx.timeBounds?.maxTime)).toBe(NOW + 600);
    expect(footprintOf(C, WASM)).toHaveLength(2);
    expect(footprintOf(C, null)).toHaveLength(1);
  });
  it('refuses bad input', () => {
    expect(() => unpricedExtend(kp.publicKey(), 'x', C, WASM, 30, NOW)).toThrow();
    expect(() => unpricedExtend(kp.publicKey(), '41', C, WASM, 0, NOW)).toThrow();
    expect(() => unpricedExtend(kp.publicKey(), '41', C, WASM, 366, NOW)).toThrow();
  });
});

describe('looking inside a signed request', () => {
  it('accepts exactly one keep-alive request for a listed contract', () => {
    const r = inspectExtend(sign(make()), [C], NOW);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.info.contractId).toBe(C); expect(r.info.days).toBe(30); expect(r.info.source).toBe(kp.publicKey()); }
  });
  it('refuses everything else', () => {
    expect(why(sign(make()), [OTHER])).toBe('unknown_contract');
    expect(why(sign(make({ keys: [...footprintOf(C, WASM), ...footprintOf(OTHER, null)] })), [C, OTHER])).toBe('unknown_contract');
    expect(why(sign(make({ rw: footprintOf(C, null) })))).toBe('writes');
    expect(why(sign(make({ keys: [xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: kp.xdrAccountId() }))] })))).toBe('bad_key');
    expect(why(sign(make({ extendTo: 400 * LEDGERS_PER_DAY })))).toBe('too_far');
    expect(why(sign(make({ extendTo: 5 })))).toBe('too_far');
    expect(why(sign(make({ fee: 2_000_000_000 })))).toBe('fee_too_high');
    expect(why(sign(make({ maxTime: NOW - 5 })))).toBe('expired');
    expect(why(sign(make({ maxTime: NOW + 99999 })))).toBe('expired');
    expect(why(make().toXDR())).toBe('no_signature');
    expect(why(sign(make(), Keypair.random()))).toBe('bad_signature');
    expect(why(sign(make({ pay: true })))).toBe('not_extend');
    expect(why('nonsense')).toBe('not_xdr');
    expect(why('A'.repeat(21000))).toBe('too_long');
  });
});

describe('the route and the screen', () => {
  it('is owner only, audited, holds no key and sends only a checked request', () => {
    const r = read('app/api/admin/ttl-extend/route.ts');
    for (const x of ['isAdminRequest', 'inspectExtend', "logAdmin('ttl.extend'", 'adminWho', 'listDeployed']) expect(r, x).toContain(x);
    expect(r.indexOf('inspectExtend')).toBeLessThan(r.indexOf('sendSigned('));
    for (const f of ['app/api/admin/ttl-extend/route.ts', 'lib/ttl-extend-server.ts', 'lib/balances-server.ts', 'components/admin/ttl-extend-button.tsx']) expect(read(f), f).not.toMatch(/secret|Keypair|\.sign\(|signTransaction/i);
    expect(read('components/admin/ttl-extend-button.tsx')).not.toMatch(/stellar-sdk|node:crypto/);
  });
  it('is on the storage lifetime panel, one button per checked contract', () => {
    const p = read('components/admin/ttl-panel.tsx');
    expect(p).toContain('<TtlExtendButton contractId={r.contractId}');
    expect(p).toContain("c.read === 'ok'");
  });
  it('is named in the activity log', () => {
    expect(pathKey('/api/admin/ttl-extend')).toBe('ttl-extend');
    expect(pathKey('/api/admin/ttl')).toBe('ttl');
    expect(pathRisk('/api/admin/ttl-extend')).toBe('critical');
    expect(pathLabel('/api/admin/ttl-extend', 'en')).toMatch(/lifetime/i);
    expect(rowTitle({ id: '1', action: 'ttl.extend', at: '2026-12-20T10:00:00Z', detail: {} } as never, 'en')).toMatch(/lifetime/i);
  });
  it('has every text in both languages', () => {
    const c = read('components/admin/ttl-extend-button.tsx');
    for (const m of c.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in TTX, m[1]).toBe(true);
    for (const k of REASONS) expect(`x_${k}` in TTX, k).toBe(true);
    for (const k of ['archived', 'not_listed', 'no_account', 'refused', 'unreachable', 'error']) expect(`r_${k}` in TTX, k).toBe(true);
    for (const [k, v] of Object.entries(TTX)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
});
