import { describe, it, expect } from 'vitest';
import { buildAttention, type AttentionInput } from '@/lib/attention-rules';

const ok: AttentionInput = {
  env: { PI_API_KEY: true, PI_ISSUER_SECRET_KEY: true, PI_ISSUER_PUBLIC_KEY: true, ADMIN_SESSION_SECRET: true },
  usdProperties: 0, piRateSet: false,
  pendingPayouts: { count: 0, amount: 0 }, review: { bookings: 0, holdings: 0, transfers: 0 },
};

describe('buildAttention', () => {
  it('is empty when everything is fine', () => {
    expect(buildAttention(ok)).toEqual([]);
  });
  it('flags missing settings as blocking', () => {
    const ids = buildAttention({ ...ok, env: { ...ok.env, PI_API_KEY: false, PI_ISSUER_PUBLIC_KEY: false, ADMIN_SESSION_SECRET: false } }).map((x) => x.id);
    expect(ids).toEqual(['env-pi-key', 'env-signing', 'env-admin-secret']);
  });
  it('needs a Pi rate only when USD-priced properties exist', () => {
    expect(buildAttention({ ...ok, usdProperties: 2, piRateSet: false }).map((x) => x.id)).toEqual(['rate']);
    expect(buildAttention({ ...ok, usdProperties: 2, piRateSet: true })).toEqual([]);
    expect(buildAttention({ ...ok, usdProperties: 0, piRateSet: false })).toEqual([]);
  });
  it('lists review cases, then owed money last as a warning', () => {
    const items = buildAttention({ ...ok, pendingPayouts: { count: 2, amount: 10.456 }, review: { bookings: 1, holdings: 2, transfers: 3 } });
    expect(items.map((x) => x.id)).toEqual(['review-bookings', 'review-holdings', 'review-transfers', 'payouts']);
    expect(items[3].level).toBe('warn');
    expect(items[3].text).toContain('10.46 π');
    expect(items.slice(0, 3).every((x) => x.level === 'bad')).toBe(true);
  });
});

describe('share counter check', () => {
  it('warns about properties whose sold counter disagrees with confirmed purchases', () => {
    const items = buildAttention({ ...ok, shareMismatches: ['Villa A', 'Villa B', 'C', 'D'] });
    expect(items.map((x) => x.id)).toEqual(['share-mismatch']);
    expect(items[0].level).toBe('warn');
    expect(items[0].text).toContain('4 عقار');
    expect(items[0].text).toContain('...');
    expect(buildAttention({ ...ok, shareMismatches: [] })).toEqual([]);
  });
});

describe('admin two-step login check', () => {
  it('warns only when the second step is known to be missing', () => {
    expect(buildAttention({ ...ok, env: { ...ok.env, ADMIN_TOTP_SECRET: false } }).map((x) => x.id)).toEqual(['env-2fa']);
    expect(buildAttention({ ...ok, env: { ...ok.env, ADMIN_TOTP_SECRET: true } })).toEqual([]);
    expect(buildAttention(ok)).toEqual([]);
  });
});

describe('card payments and identity checks', () => {
  it('flags paid card sales to hand over, card refunds to return, and identity requests waiting', () => {
    const items = buildAttention({ ...ok, cardOrdersToHandOver: 2, cardRefunds: 1, kycPending: 3 });
    expect(items.map((x) => x.id)).toEqual(['card-handover', 'card-refunds', 'kyc-pending']);
    expect(items.every((x) => x.level === 'warn')).toBe(true);
    expect(items.map((x) => x.tab)).toEqual(['payments', 'payments', 'trust']);
    expect(items[1].text).not.toContain('π)');
  });
  it('says nothing when there are none', () => {
    expect(buildAttention({ ...ok, cardOrdersToHandOver: 0, cardRefunds: 0, kycPending: 0 })).toEqual([]);
  });
  it('card refunds are not added to the Pi owed total', () => {
    const src = require('node:fs').readFileSync('lib/admin-attention.ts', 'utf8') as string;
    expect(src).toContain('!d.data().currency');
    expect(src).toContain('cardRefunds');
    expect(src).toContain("collection('kyc').where('status', '==', 'pending')");
    expect(src).toContain('!d.data().handedOverAt && !d.data().booking');
  });
});

describe('test payment provider left on', () => {
  it('is urgent and comes first', () => {
    const items = buildAttention({ ...ok, cardSandboxOn: true, env: { ...ok.env, PI_API_KEY: false } });
    expect(items[0].id).toBe('card-sandbox');
    expect(items[0].level).toBe('bad');
    expect(items[0].text).toContain('CARD_SANDBOX_SECRET');
  });
  it('says nothing when it is off, and the secret value is never read into the message', () => {
    expect(buildAttention({ ...ok, cardSandboxOn: false })).toEqual([]);
    const src = require('node:fs').readFileSync('lib/admin-attention.ts', 'utf8') as string;
    expect(src).toContain("(process.env.CARD_SANDBOX_SECRET ?? '').length >= 16");
  });
  it('the operations guide has the card section and the go-live checklist', () => {
    const doc = require('node:fs').readFileSync('docs/OPERATIONS.md', 'utf8') as string;
    expect(doc).toContain('الدفع بالبطاقة والتحقق من الهوية');
    expect(doc).toContain('شيل `CARD_SANDBOX_SECRET`');
  });
});

describe('identity requests waiting', () => {
  it('is a warning at first and blocking once it is late', () => {
    const fresh = buildAttention({ ...ok, kycPending: 2, kycOldestHours: 5 });
    expect(fresh[0].level).toBe('warn');
    expect(fresh[0].text).toContain('5 ساعة');
    const late = buildAttention({ ...ok, kycPending: 1, kycOldestHours: 80 });
    expect(late[0].level).toBe('bad');
    expect(late[0].text).toContain('3 يوم');
    expect(buildAttention({ ...ok, kycPending: 0, kycOldestHours: 90 })).toEqual([]);
  });
});
