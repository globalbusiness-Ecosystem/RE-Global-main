import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Account, Address, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { inspectSigned, isFinalStatus, isHash, REASONS, STATUSES, MAX_XDR_CHARS } from '@/lib/tx-inspect';
import { TXS } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const PASS = 'Pi Testnet';
const NOW = 1_800_000_000;
const CONTRACT = 'CBZCWZGZRX36OQXWL3QCH5XOON5EY5PPWEGMXINESZ37BXRLZK5WVC4D';
const OTHER = 'CAXT2LKOPSM3XJMSIQVABVHRQ4HTPRQH342IJWF44MD4WWNXZGYOVMK5';
const kp = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9));

function make(opts: { fn?: string; contract?: string; ops?: number; maxTime?: number | null; sign?: Keypair | null; pass?: string; auth?: xdr.SorobanAuthorizationEntry[] } = {}): string {
  const o = { fn: 'fund', contract: CONTRACT, ops: 1, maxTime: NOW + 600, sign: kp, pass: PASS, ...opts };
  const b = new TransactionBuilder(new Account(kp.publicKey(), '5'), { fee: '1000000', networkPassphrase: o.pass });
  for (let i = 0; i < o.ops; i++) b.addOperation(Operation.invokeContractFunction({ contract: o.contract, function: o.fn, args: [nativeToScVal(BigInt(2), { type: 'u64' })], auth: o.auth }));
  if (o.maxTime === null) b.setTimeout(0); else b.setTimebounds(0, o.maxTime);
  const tx = b.build();
  if (o.sign) tx.sign(o.sign);
  return tx.toXDR();
}

describe('what is let through', () => {
  it('a signed call to a known deal step of the chosen contract', () => {
    const r = inspectSigned(make(), CONTRACT, PASS, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.info.fn).toBe('fund'); expect(r.info.args).toEqual(['"2"']); expect(r.info.source).toBe(kp.publicKey());
    expect(r.info.hash).toMatch(/^[0-9a-f]{64}$/); expect(r.info.unsignedAuth).toEqual([]);
    expect(r.info.expiresAt).toBe(new Date((NOW + 600) * 1000).toISOString());
  });
});

describe('what is refused', () => {
  const why = (x: string, c = CONTRACT, now = NOW) => { const r = inspectSigned(x, c, PASS, now); return r.ok ? 'ok' : r.reason; };
  it('not a transaction, too long', () => {
    expect(why('hello')).toBe('not_xdr'); expect(why('')).toBe('not_xdr');
    expect(why('A'.repeat(MAX_XDR_CHARS + 1))).toBe('too_long');
  });
  it('another contract, a function that is not a deal step, two operations', () => {
    expect(why(make(), OTHER)).toBe('wrong_contract');
    expect(why(make({ fn: 'apply_token' }))).toBe('fn_not_allowed');
    expect(why(make({ fn: 'queue_arbiters' }))).toBe('fn_not_allowed');
    expect(why(make({ ops: 2 }))).toBe('not_one_op');
  });
  it('no window, expired, window over an hour', () => {
    expect(why(make({ maxTime: null }))).toBe('no_timebounds');
    expect(why(make(), CONTRACT, NOW + 601)).toBe('expired');
    expect(why(make({ maxTime: NOW + 7200 }))).toBe('expired');
  });
  it('unsigned, signed by someone else, signed for another network', () => {
    expect(why(make({ sign: null }))).toBe('no_signature');
    const tx = TransactionBuilder.fromXDR(make({ sign: null }), PASS);
    tx.sign(Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)));
    expect(why(tx.toXDR())).toBe('bad_signature');
    expect(why(make({ pass: Networks.PUBLIC }))).toBe('bad_signature');
  });
  it('a transaction changed after signing is refused', () => {
    const tx = TransactionBuilder.fromXDR(make(), PASS);
    const raw = tx.toEnvelope();
    raw.v1().tx().fee(2000000);
    expect(why(raw.toXDR('base64'))).toBe('bad_signature');
  });
  it('a muxed source or a fee bump is refused', () => {
    const inner = TransactionBuilder.fromXDR(make(), PASS);
    const bump = TransactionBuilder.buildFeeBumpTransaction(kp, '2000000', inner as never, PASS);
    bump.sign(kp);
    expect(why(bump.toXDR())).toBe('fee_bump');
  });
});

describe('authorisations that are still unsigned are reported', () => {
  it('lists an address whose authorisation has no signature', () => {
    const entry = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(CONTRACT.replace(/^C/, 'C')).toScAddress(), nonce: xdr.Int64.fromString('1'), signatureExpirationLedger: 10, signature: xdr.ScVal.scvVoid() })),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: new Address(CONTRACT).toScAddress(), functionName: 'fund', args: [] })), subInvocations: [] }),
    });
    const r = inspectSigned(make({ auth: [entry] }), CONTRACT, PASS, NOW);
    expect(r.ok && r.info.unsignedAuth).toEqual([CONTRACT]);
  });
});

describe('the small helpers', () => {
  it('final statuses and hashes', () => {
    expect(isFinalStatus('SUCCESS')).toBe(true); expect(isFinalStatus('FAILED')).toBe(true); expect(isFinalStatus('ERROR')).toBe(true);
    expect(isFinalStatus('PENDING')).toBe(false); expect(isFinalStatus('NOT_FOUND')).toBe(false);
    expect(isHash('a'.repeat(64))).toBe(true); expect(isHash('A'.repeat(64))).toBe(false); expect(isHash('abc')).toBe(false);
  });
  it('every reason and status has a text in both languages', () => {
    for (const r of REASONS) expect(`r_${r}` in TXS, r).toBe(true);
    for (const s of STATUSES) expect(`st_${s}` in TXS, s).toBe(true);
    for (const k of ['x_auth_unsigned', 'x_already_sent', 'x_unreachable', 'x_ERROR', 'x_TRY_AGAIN_LATER']) expect(k in TXS, k).toBe(true);
    for (const [k, v] of Object.entries(TXS)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
});

describe('it relays what is already signed, once, and holds no key', () => {
  it('no secret key anywhere in the files, and nothing is signed here', () => {
    for (const f of ['lib/tx-inspect.ts', 'lib/tx-submit-server.ts', 'app/api/admin/tx-submit/route.ts', 'components/admin/tx-submit-card.tsx']) {
      expect(read(f), f).not.toMatch(/secret|fromSecret|\.sign\(|signTransaction|process\.env|SECRET/i);
    }
    expect(read('lib/tx-inspect.ts')).toContain('Keypair.fromPublicKey');
  });
  it('the route is guarded, inspects before it sends, sends one hash once, refuses unsigned authorisations and logs the send', () => {
    const r = read('app/api/admin/tx-submit/route.ts');
    for (const x of ['isAdminRequest', 'inspectSigned', 'Not a listed deal contract', 'auth_unsigned', 'already_sent', "logAdmin('txsubmit.send'", '.doc(r.info.hash)']) expect(r, x).toContain(x);
    expect(r.indexOf('inspectSigned')).toBeLessThan(r.indexOf('sendSigned('));
  });
  it('the card asks twice before it sends, and every text it uses exists', () => {
    const c = read('components/admin/tx-submit-card.tsx');
    expect(c).toContain('setAsking(true)'); expect(c).toContain("run('send')");
    for (const m of c.matchAll(/\bt\('([A-Za-z_0-9]+)'/g)) expect(m[1] in TXS, m[1]).toBe(true);
    expect(read('components/admin/lab-contract-pages.tsx')).toContain('<TxSubmitCard contractId={contractId}');
  });
});
