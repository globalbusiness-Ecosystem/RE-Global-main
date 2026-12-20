import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Account, Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { PASSPHRASE, REASONS, buildTrustline, inspectTrustline, isAssetCode, isIssuer } from '@/lib/trustline';
import { TRL } from '@/lib/admin-panels-i18n';
import { pathKey, pathLabel, pathRisk } from '@/lib/audit-paths';
import { rowTitle } from '@/lib/audit-labels';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const NOW = 1_800_000_000;
const issuer = Keypair.random().publicKey();
const signedBy = (kp: Keypair, xdrText: string) => { const tx = TransactionBuilder.fromXDR(xdrText, PASSPHRASE); tx.sign(kp); return tx.toXDR(); };

describe('building the request', () => {
  const kp = Keypair.random();
  it('builds one unsigned change-trust transaction with a short life', () => {
    const b = buildTrustline(kp.publicKey(), '41', 'TREH', issuer, NOW);
    const tx = TransactionBuilder.fromXDR(b.xdr, PASSPHRASE);
    expect(tx.signatures).toHaveLength(0);
    expect((tx as { operations: { type: string }[] }).operations.map((o) => o.type)).toEqual(['changeTrust']);
    expect(Number((tx as { timeBounds?: { maxTime: string } }).timeBounds?.maxTime)).toBe(NOW + 600);
    expect(b.hash).toMatch(/^[0-9a-f]{64}$/);
    expect((tx as { sequence: string }).sequence).toBe('42'); // current 41, the builder adds one itself (adding one more is what made the network refuse with tx_bad_seq)
  });
  it('refuses bad input', () => {
    expect(() => buildTrustline('GBAD', '41', 'TREH', issuer, NOW)).toThrow();
    expect(() => buildTrustline(kp.publicKey(), '41', 'bad code!', issuer, NOW)).toThrow();
    expect(() => buildTrustline(kp.publicKey(), 'x', 'TREH', issuer, NOW)).toThrow();
    expect(isAssetCode('TREH')).toBe(true); expect(isAssetCode('')).toBe(false); expect(isIssuer(issuer)).toBe(true); expect(isIssuer('x')).toBe(false);
  });
  it('the preset TREH issuer in the card is a valid address', () => {
    const m = read('components/admin/trustline-card.tsx').match(/useState\('(G[A-Z2-7]{55})'\)/);
    expect(m && isIssuer(m[1])).toBe(true);
  });
});

describe('looking inside a signed request', () => {
  const kp = Keypair.random();
  const make = (o: { ops?: number; limit?: string; maxTime?: number; src?: Keypair } = {}) => {
    const b = new TransactionBuilder(new Account(kp.publicKey(), '41'), { fee: '1000000', networkPassphrase: PASSPHRASE });
    for (let i = 0; i < (o.ops ?? 1); i++) b.addOperation(Operation.changeTrust({ asset: new Asset('TREH', issuer), ...(o.limit ? { limit: o.limit } : {}) }));
    return b.setTimebounds(0, o.maxTime ?? NOW + 600).build().toXDR();
  };
  it('accepts one signed hold-the-token request', () => {
    const r = inspectTrustline(signedBy(kp, make()), NOW);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.info.source).toBe(kp.publicKey()); expect(r.info.code).toBe('TREH'); expect(r.info.issuer).toBe(issuer); }
  });
  it('refuses everything else', () => {
    const reason = (x: string) => { const r = inspectTrustline(x, NOW); return r.ok ? 'ok' : r.reason; };
    expect(reason(make())).toBe('no_signature');
    expect(reason(signedBy(Keypair.random(), make()))).toBe('bad_signature');
    expect(reason(signedBy(kp, make({ ops: 2 })))).toBe('not_one_op');
    expect(reason(signedBy(kp, make({ limit: '0' })))).toBe('removes_trust');
    expect(reason(signedBy(kp, make({ maxTime: NOW - 5 })))).toBe('expired');
    expect(reason(signedBy(kp, make({ maxTime: NOW + 99999 })))).toBe('expired');
    expect(reason('nonsense')).toBe('not_xdr');
    expect(reason('A'.repeat(6000))).toBe('too_long');
    const pay = new TransactionBuilder(new Account(kp.publicKey(), '41'), { fee: '1000000', networkPassphrase: PASSPHRASE }).addOperation(Operation.payment({ destination: issuer, asset: Asset.native(), amount: '1' })).setTimebounds(0, NOW + 600).build();
    pay.sign(kp);
    expect(reason(pay.toXDR())).toBe('not_trust');
  });
});

describe('the route and the screen', () => {
  it('is owner only, audited, holds no key and sends only a checked request', () => {
    const r = read('app/api/admin/trustline/route.ts');
    for (const x of ['isAdminRequest', 'inspectTrustline', "logAdmin('trustline.send'", 'adminWho']) expect(r, x).toContain(x);
    expect(r.indexOf('inspectTrustline')).toBeLessThan(r.indexOf('sendToHorizon('));
    for (const f of ['app/api/admin/trustline/route.ts', 'lib/trustline-server.ts', 'components/admin/trustline-card.tsx']) expect(read(f), f).not.toMatch(/secret|Keypair|\.sign\(|signTransaction/i);
    expect(read('components/admin/trustline-card.tsx')).not.toMatch(/stellar-sdk|node:crypto/);
    expect(r).not.toContain('BigInt(1)');
  });
  it('is named in the activity log', () => {
    expect(pathKey('/api/admin/trustline')).toBe('trustline');
    expect(pathRisk('/api/admin/trustline')).toBe('critical');
    expect(pathLabel('/api/admin/trustline', 'en')).toMatch(/trustline/i);
    expect(rowTitle({ id: '1', action: 'trustline.send', at: '2026-12-20T10:00:00Z', detail: {} } as never, 'en')).toMatch(/Trustline/);
  });
  it('has every text in both languages', () => {
    const c = read('components/admin/trustline-card.tsx');
    for (const m of c.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in TRL, m[1]).toBe(true);
    for (const k of REASONS) expect(`x_${k}` in TRL, k).toBe(true);
    for (const k of ['no_account', 'already', 'unreachable', 'error']) expect(`r_${k}` in TRL, k).toBe(true);
    for (const [k, v] of Object.entries(TRL)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
});
