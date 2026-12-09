import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { DeployedContract } from '@/lib/deployed-contracts';
import { CONTRACT_VIEW_LABELS, cv } from '@/lib/contract-view-labels';
import { guardFor, PROPERTY_ID_RE } from '@/lib/property-guard';

const read = (p: string) => readFileSync(p, 'utf8');
const entry = (over: Partial<DeployedContract> = {}): DeployedContract => ({
  contractId: 'CCRENVNPQNRC434NRALED3KWIXFQ3XQXUPVCIGQQ2FB6VWGR4YE4YAJX', kind: 'deal', network: 'pi-testnet', status: 'test', visibility: 'public',
  arbiters: ['GA', 'GB', 'GC'], threshold: 2, wasmHash: 'ab'.repeat(32), label: 'Deal', ...over,
} as DeployedContract);

describe('who may see the guarantee', () => {
  it('shows it only when the kind fits, the lab says ready, and the owner shows it', () => {
    const g = guardFor({ propertyType: 'buy', entry: entry(), lab: 'ready' });
    expect(g).not.toBeNull();
    expect(g).toMatchObject({ required: 2, total: 3, kind: 'deal' });
  });
  it('shows nothing without a contract, with the wrong kind, or when the lab is not ready', () => {
    expect(guardFor({ propertyType: 'buy', entry: null, lab: null })).toBeNull();
    expect(guardFor({ propertyType: 'invest', entry: entry({ kind: 'deal' }), lab: 'ready' })).toBeNull(); // shares need a shares contract
    expect(guardFor({ propertyType: 'buy', entry: entry(), lab: 'unproven' })).toBeNull();
    expect(guardFor({ propertyType: 'buy', entry: entry(), lab: 'problem' })).toBeNull();
    expect(guardFor({ propertyType: 'buy', entry: entry(), lab: null })).toBeNull();
  });
  it('shows nothing for a hidden or retired contract', () => {
    expect(guardFor({ propertyType: 'buy', entry: entry({ visibility: 'private' }), lab: 'ready' })).toBeNull();
    expect(guardFor({ propertyType: 'buy', entry: entry({ status: 'retired' }), lab: 'ready' })).toBeNull();
  });
  it('never carries an arbiter address', () => {
    const g = guardFor({ propertyType: 'buy', entry: entry(), lab: 'ready' });
    expect(JSON.stringify(g)).not.toMatch(/"GA"|"GB"|"GC"|arbiters/);
  });
  it('accepts only sane property ids', () => {
    expect(PROPERTY_ID_RE.test('abc_DEF-123')).toBe(true);
    for (const bad of ['', 'a/b', 'a b', '../x', 'x'.repeat(129)]) expect(PROPERTY_ID_RE.test(bad), bad).toBe(false);
  });
});

describe('the words', () => {
  it('the title and the payment line exist in all seven languages', () => {
    for (const k of ['guardTitle', 'guardPay'] as const) {
      for (const l of ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const) expect(CONTRACT_VIEW_LABELS[k][l].length, `${k} ${l}`).toBeGreaterThan(5);
    }
    expect(cv('guardTitle', 'ar')).toContain('عقد ذكي');
    expect(cv('guardTitle', 'xx')).toBe(CONTRACT_VIEW_LABELS.guardTitle.en);
  });
});

describe('where it appears', () => {
  it('the public route answers ?property= with the same rate limit, and rejects bad ids', () => {
    const s = read('app/api/onchain/route.ts');
    expect(s).toContain("searchParams.get('property')"); expect(s).toContain('PROPERTY_ID_RE.test(property)'); expect(s).toContain('guardForProperty(property)');
    expect(s.indexOf('ipLimited')).toBeLessThan(s.indexOf('guardForProperty(property)'));
  });
  it('the server reads the tie, the property and the lab before it says anything', () => {
    const s = read('lib/onchain-property-server.ts');
    for (const part of ["collection('property_chain')", "collection('properties')", 'getLabState()', 'pageState(contractChecks', 'guardFor(']) expect(s).toContain(part);
  });
  it('every detail screen of a real property shows the card before the pay button', () => {
    for (const f of ['buy', 'invest', 'rent', 'hotel', 'abroad', 'tokenized']) {
      const s = read(`components/pages/${f}-page.tsx`);
      expect(s, f).toContain("import { PropertyGuard } from '@/components/guard-card'");
      expect(s.split('<PropertyGuard propertyId={prop.id}').length - 1, f).toBe(1);
      expect(s.indexOf('<PropertyGuard propertyId={prop.id}'), f).toBeLessThan(s.indexOf('<UnifiedPaymentButton\n            propertyId={prop.id}') >= 0 ? s.indexOf('<UnifiedPaymentButton\n            propertyId={prop.id}') : s.indexOf('<UnifiedPaymentButton\n              propertyId={prop.id}'));
    }
  });
  it('the public property page and the payment preview show it too', () => {
    expect(read('app/p/[id]/page.tsx')).toContain('<GuardCard info={guard} language={lang} />');
    expect(read('components/payment-preview.tsx')).toContain('<PropertyGuard propertyId={propertyId} language={language} pay />');
    expect(read('components/pages/buy-page.tsx')).toContain('<PaymentPreview propertyId={prop.id}');
  });
  it('"My contracts" prefers the contract named on the contract, then the one that guards its property, then the published one', () => {
    const s = read('components/contract-chain.tsx');
    expect(s).toContain('c.onchain ? general : own ?? general');
    expect(read('components/pages/contracts-page.tsx')).toContain('<ContractChain c={c} language={language} />');
  });
  it('the card shows no arbiter address and sends nothing to the chain', () => {
    expect(read('components/guard-card.tsx')).not.toMatch(/arbiter|stellar|soroban|secret/i);
  });
});
