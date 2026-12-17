import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = (f: string) => readFileSync(join(process.cwd(), `components/admin/${f}.tsx`), 'utf8');
const NATIVE = /(?<![\w.])(?:window\.)?(prompt|confirm|alert)\(/;

describe('money, identity and compliance actions use the admin dialog', () => {
  const panels = ['payouts-panel', 'kyc-panel', 'compliance-panel', 'card-orders-panel', 'distributions-panel', 'holdings-panel', 'users-tab'];
  it('none of them opens a browser box any more', () => {
    for (const p of panels) expect(src(p), p).not.toMatch(NATIVE);
  });
  it('each one asks through useFeedback', () => {
    for (const p of panels) { const s = src(p); expect(s, p).toContain('useFeedback()'); expect(s, p).toContain('fb.confirm('); }
  });
  it('one dialog carries the note: marking a payout paid or a card order handed over asks for the reference inside the confirmation', () => {
    for (const p of ['payouts-panel', 'card-orders-panel']) expect(src(p), p).toMatch(/reasonLabel: t\('notePrompt'\)/);
  });
  it('a rejection and a compliance note need a written reason; an approval of income needs the net amount typed', () => {
    expect(src('kyc-panel')).toMatch(/reasonLabel: t\('rejectPrompt'\), requireReason: true/);
    expect(src('compliance-panel')).toMatch(/requireReason: true/);
    expect(src('distributions-panel')).toContain('typeToConfirm: String(s.net)');
    expect(src('distributions-panel')).toContain('confirm: typed');
  });
  it('destructive ones are red: refunds, purges, draft cancels, income approval, bans', () => {
    for (const [p, n] of [['holdings-panel', 1], ['kyc-panel', 3], ['distributions-panel', 2], ['users-tab', 1]] as const) expect((src(p).match(/danger: true/g) ?? []).length, p).toBeGreaterThanOrEqual(n);
  });
});
