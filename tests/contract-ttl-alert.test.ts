import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildAttention, type AttentionInput } from '@/lib/attention-rules';
import { lowTtl } from '@/lib/ttl';

const base: AttentionInput = {
  env: { PI_API_KEY: true, PI_ISSUER_SECRET_KEY: true, PI_ISSUER_PUBLIC_KEY: true, ADMIN_SESSION_SECRET: true },
  usdProperties: 0, piRateSet: true, pendingPayouts: { count: 0, amount: 0 }, review: { bookings: 0, holdings: 0, transfers: 0 },
};

describe('contract storage lifetime alert', () => {
  it('lowTtl counts only contracts under 30 days and reports the lowest', () => {
    expect(lowTtl([59, 90, 30])).toBeUndefined();
    expect(lowTtl([])).toBeUndefined();
    expect(lowTtl([59, 12, 0, 29])).toEqual({ count: 3, minDays: 0 });
    expect(lowTtl([-5, NaN])).toEqual({ count: 1, minDays: 0 });
  });
  it('says nothing when all is fine, warns under a month, blocks under a week', () => {
    expect(buildAttention(base).some((i) => i.id === 'contract-ttl')).toBe(false);
    expect(buildAttention({ ...base, contractTtl: { count: 1, minDays: 20 } }).find((i) => i.id === 'contract-ttl')?.level).toBe('warn');
    expect(buildAttention({ ...base, contractTtl: { count: 2, minDays: 6 } }).find((i) => i.id === 'contract-ttl')?.level).toBe('bad');
    expect(buildAttention({ ...base, contractTtl: { count: 1, minDays: 0 } }).find((i) => i.id === 'contract-ttl')?.text).toContain('0 يوم');
  });
  it('the reader is read only: no keys, no signing, no sending', () => {
    const s = readFileSync('lib/ttl-alert-server.ts', 'utf8');
    expect(s).toContain("c.status !== 'retired'");
    expect(s).not.toMatch(/secret|Keypair|\.sign\(|sendSigned|process\.env/i);
    expect(readFileSync('lib/admin-attention.ts', 'utf8')).toContain('contractTtlAlert');
  });
});
