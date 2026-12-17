import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADMUI } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const panel = (n: string) => read(`components/admin/${n}.tsx`);

describe('one look for loading and failing', () => {
  const ui = read('components/admin/admin-ui.tsx');
  it('the placeholder is announced, hidden from the page flow of readers, and respects reduced motion', () => {
    expect(ui).toContain('role="status" aria-busy="true"');
    expect(ui).toContain('motion-safe:animate-pulse');
  });
  it('a failure is an alert with a retry button, in both languages', () => {
    expect(ui).toContain('role="alert"');
    expect(ui).toContain("pick(ADMUI, 'retry', lang)");
    for (const k of ['loading', 'retry'] as const) { expect(ADMUI[k].ar.length).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(ADMUI[k].en)).toBe(false); }
  });
  it('the panels that used to show nothing while loading show the placeholder, and a failure can be retried', () => {
    for (const n of ['bookings-panel', 'holdings-panel', 'market-admin-panel', 'arrivals-panel', 'occupancy-panel', 'reviews-panel']) expect(panel(n), n).toContain('<LoadState error={error}');
    for (const n of ['card-orders-panel', 'kyc-panel', 'payouts-panel', 'compliance-panel', 'admins-panel']) { const s = panel(n); expect(s, n).toContain('<Failure message={error}'); expect(s, n).toContain('<Loading />'); }
  });
  it('a retry clears the old error before it loads again, so the screen does not stay on the failure', () => {
    for (const n of ['holdings-panel', 'card-orders-panel', 'kyc-panel']) expect(panel(n), n).toContain("setError(''); load();");
  });
  it('no fetching panel returns an empty page while its data is loading: the count only goes down', () => {
    const files = readdirSync(join(process.cwd(), 'components/admin')).filter((f) => f.endsWith('.tsx'));
    const n = files.reduce((c, f) => c + (read(`components/admin/${f}`).match(/if \(!(data|rows|items|list|users)\) return null;/g)?.length ?? 0), 0);
    expect(n).toBeLessThanOrEqual(2);
  });
});
