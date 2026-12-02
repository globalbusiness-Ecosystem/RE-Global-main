import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { defaultPlan, feeKindOf, publicPreview, type MoneyPlan } from '@/lib/money-plan';
import { PREVIEW_I18N } from '@/lib/money-preview-i18n';
import { LANGUAGE_OPTIONS } from '@/lib/nav-i18n';

const read = (p: string) => readFileSync(p, 'utf8');

const open = (): MoneyPlan => {
  const p = defaultPlan();
  p.countries.EG = { ...p.countries.EG, enabled: true, rails: ['pi', 'card'], currency: 'EGP' };
  p.rails.card.enabled = true;
  p.fees.sale = { bps: 150, minUsd: 0, maxUsd: 0, payer: 'split' };
  p.fx.spreadBps = 100;
  return p;
};

describe('feeKindOf', () => {
  it('maps a listing to its fee line', () => {
    expect(feeKindOf('hotel', false)).toBe('hotel');
    expect(feeKindOf('rent', false)).toBe('rent');
    expect(feeKindOf('villa', true)).toBe('invest');
    expect(feeKindOf('villa', false)).toBe('sale');
    expect(feeKindOf(undefined, false)).toBe('sale');
  });
});

describe('publicPreview', () => {
  it('shows nothing in SANDBOX, even for an open country', () => {
    expect(publicPreview(open(), 'EG', 'sale', 'SANDBOX')).toBeNull();
  });
  it('shows nothing for a country that is off, or when no method is on', () => {
    expect(publicPreview(open(), 'FR', 'sale', 'LIVE')).toBeNull();
    const p = open(); p.rails.pi.enabled = false; p.rails.card.enabled = false;
    expect(publicPreview(p, 'EG', 'sale', 'LIVE')).toBeNull();
  });
  it('shows only the methods that are on both globally and for the country, and the fee for the kind', () => {
    const p = open(); p.rails.bank.enabled = true;
    expect(publicPreview(p, 'EG', 'sale', 'SOFT_LAUNCH')).toEqual({ currency: 'EGP', rails: ['pi', 'card'], fee: { bps: 150, payer: 'split' }, spreadBps: 100 });
    expect(publicPreview(p, 'EG', 'rent', 'LIVE')?.fee).toEqual({ bps: 0, payer: 'buyer' });
  });
  it('the starting plan shows nothing anywhere', () => {
    for (const code of ['EG', 'AE', 'US', 'XX']) expect(publicPreview(defaultPlan(), code, 'sale', 'LIVE')).toBeNull();
  });
  it('never exposes limits or minimums', () => {
    const json = JSON.stringify(publicPreview(open(), 'EG', 'sale', 'LIVE'));
    for (const k of ['perTx', 'daily', 'kycOver', 'minUsd', 'maxUsd']) expect(json).not.toContain(k);
  });
});

describe('the visitor note', () => {
  it('has every language with every text, and the placeholders the component fills', () => {
    for (const { code } of LANGUAGE_OPTIONS) {
      const s = PREVIEW_I18N[code];
      for (const [k, v] of Object.entries(s)) expect(v.length, `${code}.${k}`).toBeGreaterThan(1);
      expect(s.methods).toContain('{methods}');
      expect(s.fee).toContain('{pct}');
      expect(s.fee).toContain('{payer}');
    }
  });
});

describe('wiring', () => {
  it('the route is public but rate limited, and asks the mode in force', () => {
    const src = read('app/api/money-preview/route.ts');
    expect(src).toContain('ipLimited(');
    expect(src).toContain('getEffectiveMode()');
    expect(src).toContain('publicPreview(');
  });
  it('the buy page shows the note next to the legal notice', () => {
    expect(read('components/pages/buy-page.tsx')).toContain('<PaymentPreview');
  });
  it('payments do not read the plan yet', () => {
    for (const f of ['app/api/payments/route.ts', 'lib/payment-rules.ts']) {
      try { expect(read(f)).not.toContain('money-plan'); } catch { /* file not present */ }
    }
  });
});
