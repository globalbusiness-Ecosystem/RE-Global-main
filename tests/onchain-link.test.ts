import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { PROOF_SCHEMA, TEST_NOTICE, buildProof, isPlatformId, parseRef, pickFeatured, proofFileName, proofPath, toPublic, verifyChainPath } from '@/lib/onchain-link';
import { CONTRACT_VIEW_LABELS, cv } from '@/lib/contract-view-labels';

const read = (p: string) => readFileSync(p, 'utf8');
const contract = () => StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));
const row = (o: Record<string, unknown> = {}) => ({ contractId: contract(), network: 'pi-testnet', kind: 'deal', status: 'test', visibility: 'public', arbiters: [Keypair.random().publicKey(), Keypair.random().publicKey(), Keypair.random().publicKey()], threshold: 2, wasmHash: 'ab'.repeat(32), label: 'Test', ...o });
const platform = { id: 'c-1', propertyTitle: 'Villa', type: 'buy', contractHash: 'h'.repeat(64), txid: 'tx', signedAt: '2026-12-06T00:00:00.000Z' };

describe('what people may see', () => {
  it('a public contract shows how many must sign, and never the arbiters', () => {
    const p = toPublic(row())!;
    expect(p.required).toBe(2); expect(p.total).toBe(3);
    expect(JSON.stringify(p)).not.toMatch(/\bG[A-Z2-7]{55}\b/);
    expect(Object.keys(p)).not.toContain('arbiters');
  });
  it('a hidden or retired contract is not shown', () => {
    expect(toPublic(row({ visibility: 'private' }))).toBeNull();
    expect(toPublic(row({ status: 'retired' }))).toBeNull();
  });
  it('the featured contract is a public deal contract, a candidate first', () => {
    const a = row({ status: 'test' }); const b = row({ status: 'candidate' });
    expect(pickFeatured([a, b])!.contractId).toBe(b.contractId);
    expect(pickFeatured([a, row({ kind: 'shares' })])!.contractId).toBe(a.contractId);
    expect(pickFeatured([row({ visibility: 'private' }), row({ status: 'retired' }), row({ kind: 'shares' })])).toBeNull();
    expect(pickFeatured([])).toBeNull();
  });
});

describe('the tie stored on a platform contract', () => {
  it('accepts a contract address with or without a deal number, and refuses the rest', () => {
    const c = contract();
    expect(parseRef({ contractId: c })).toEqual({ contractId: c });
    expect(parseRef({ contractId: c, dealId: 7 })).toEqual({ contractId: c, dealId: '7' });
    for (const bad of [null, 'x', {}, { contractId: 'nope' }, { contractId: Keypair.random().publicKey() }, { contractId: c, dealId: '1; x' }, { contractId: c, dealId: '-1' }, { contractId: c, dealId: '1'.repeat(21) }]) expect(parseRef(bad), JSON.stringify(bad)).toBeNull();
  });
  it('paths and file names are safe and fixed in shape', () => {
    const c = contract();
    expect(verifyChainPath(c)).toBe(`/verify/chain/${c}`);
    expect(verifyChainPath(c, '9')).toBe(`/verify/chain/${c}?deal=9`);
    expect(proofPath('a b')).toBe('/api/onchain/proof?contract=a%20b');
    expect(proofFileName('../x/y.z')).toBe('re-contract-xyz-onchain.json');
    expect(isPlatformId('abc_12-3')).toBe(true);
    for (const bad of ['', '../x', 'a b', 'x'.repeat(65), 5, null]) expect(isPlatformId(bad)).toBe(false);
  });
});

describe('the proof file', () => {
  const info = toPublic(row())!;
  const at = '2026-12-06T10:00:00.000Z';
  it('has a fixed schema, the test notice, and the fingerprints of the platform contract', () => {
    const p = buildProof({ platform, info, ref: null, origin: 'https://x.app', generatedAt: at });
    expect(p.schema).toBe(PROOF_SCHEMA); expect(p.notice).toBe(TEST_NOTICE);
    expect(p.platformContract.contractHash).toBe(platform.contractHash);
    expect(p.onchain.contractId).toBe(info.contractId);
    expect(p.onchain.linkedToThisContract).toBe(false); expect(p.onchain.dealId).toBeNull();
    expect(p.verifyUrl).toBe(`https://x.app/verify/chain/${info.contractId}`);
    expect(Object.keys(p)).toEqual(['schema', 'generatedAt', 'notice', 'platformContract', 'onchain', 'verifyUrl']);
  });
  it('names the exact deal only when the platform contract is tied to this smart contract', () => {
    const linked = buildProof({ platform, info, ref: { contractId: info.contractId, dealId: '12' }, origin: 'https://x.app', generatedAt: at });
    expect(linked.onchain.linkedToThisContract).toBe(true); expect(linked.onchain.dealId).toBe('12');
    expect(linked.verifyUrl).toBe(`https://x.app/verify/chain/${info.contractId}?deal=12`);
    const other = buildProof({ platform, info, ref: { contractId: contract(), dealId: '12' }, origin: 'https://x.app', generatedAt: at });
    expect(other.onchain.linkedToThisContract).toBe(false); expect(other.onchain.dealId).toBeNull();
  });
  it('is the same bytes for the same input, and holds no key or arbiter address', () => {
    const a = JSON.stringify(buildProof({ platform, info, ref: null, origin: 'https://x.app', generatedAt: at }));
    expect(JSON.stringify(buildProof({ platform, info, ref: null, origin: 'https://x.app', generatedAt: at }))).toBe(a);
    expect(a).not.toMatch(/\b[GS][A-Z2-7]{55}\b/);
  });
});

describe('the pages and routes', () => {
  it('both public routes are rate limited, and only show the public view', () => {
    for (const f of ['app/api/onchain/route.ts', 'app/api/onchain/proof/route.ts']) {
      const s = read(f);
      expect(s).toContain('ipLimited('); expect(s).toContain('no-store');
      expect(s).not.toMatch(/arbiters|secret|Keypair/i);
    }
    expect(read('lib/onchain-public-server.ts')).toMatch(/toPublic\(r\)/);
  });
  it('the proof route is a download and validates the contract id first', () => {
    const s = read('app/api/onchain/proof/route.ts');
    expect(s).toContain('Content-Disposition'); expect(s).toContain('attachment');
    expect(s.indexOf('isPlatformId(id)')).toBeGreaterThan(-1);
    expect(s.indexOf('isPlatformId(id)')).toBeLessThan(s.indexOf("collection('contracts')"));
  });
  it('the public page checks the address and shows the test notice and a QR', () => {
    const s = read('app/verify/chain/[contractId]/page.tsx');
    expect(s).toContain('isContractId(contractId)'); expect(s).toContain("cv('chainNotice', lang)"); expect(s).toContain('QRCode.toDataURL');
    expect(CONTRACT_VIEW_LABELS.chainNotice.en).toBe(TEST_NOTICE);
  });
  it('the contract card shows the card, the QR, the download, and the PDF lines', () => {
    const s = read('components/contract-detail-view.tsx');
    expect(s).toContain('useOnchainInfo(contract.onchain?.contractId)');
    expect(s).toContain("cv('chainDownload', language)"); expect(s).toContain('proofPath(contract.id)'); expect(s).toContain('ON-CHAIN GUARANTEE (TEST NETWORK)');
  });
  it('every new label exists in 7 languages and is filled in', () => {
    for (const k of ['chainTitle', 'chainTest', 'chainSigners', 'chainContract', 'chainDeal', 'chainScan', 'chainDownload'] as const) {
      expect(CONTRACT_VIEW_LABELS).toHaveProperty(k);
      for (const l of ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh']) expect(CONTRACT_VIEW_LABELS[k][l as 'en'].length, `${k}.${l}`).toBeGreaterThan(1);
    }
    for (const l of ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh']) { const t = cv('chainSigners', l, { k: 2, n: 3 }); expect(t).toContain('2'); expect(t).toContain('3'); }
  });
});
