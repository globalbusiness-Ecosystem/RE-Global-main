import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canConfirm, cycleIndex, dropToast, MAX_TOASTS, pushToast, toastMs, errorText, type Toast } from '@/lib/admin-feedback';
import { FEED } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('confirmation rules', () => {
  it('a plain confirmation can always be accepted', () => { expect(canConfirm({ title: 'x' }, '', '')).toBe(true); });
  it('type-to-confirm needs the exact text, ignoring outer spaces', () => {
    const o = { title: 'x', typeToConfirm: '120' };
    expect(canConfirm(o, '12', '')).toBe(false); expect(canConfirm(o, ' 120 ', '')).toBe(true);
  });
  it('a required reason needs a few real characters', () => {
    const o = { title: 'x', requireReason: true };
    expect(canConfirm(o, '', '  ')).toBe(false); expect(canConfirm(o, '', 'ab')).toBe(false); expect(canConfirm(o, '', 'fraud')).toBe(true);
    expect(canConfirm({ title: 'x', reasonLabel: 'r' }, '', '')).toBe(true); // an optional reason stays optional
  });
  it('Tab wraps inside the dialog in both directions', () => {
    expect(cycleIndex(0, 3, false)).toBe(1); expect(cycleIndex(2, 3, false)).toBe(0);
    expect(cycleIndex(0, 3, true)).toBe(2); expect(cycleIndex(-1, 3, true)).toBe(2); expect(cycleIndex(-1, 3, false)).toBe(0);
    expect(cycleIndex(0, 0, false)).toBe(-1);
  });
});

describe('notices', () => {
  it('keeps the newest few, drops one, and shows a repeated notice once', () => {
    let l: Toast[] = [];
    for (let i = 0; i < 7; i++) l = pushToast(l, { kind: 'ok', text: 'n' + i }, i);
    expect(l.length).toBe(MAX_TOASTS); expect(l[l.length - 1].text).toBe('n6');
    expect(pushToast(l, { kind: 'ok', text: 'n6' }, 99)).toBe(l);
    expect(dropToast(l, l[0].id).length).toBe(MAX_TOASTS - 1);
    expect(toastMs('error')).toBeGreaterThan(toastMs('ok'));
    expect(errorText(new Error('boom'))).toBe('boom'); expect(errorText(undefined)).toBe('');
  });
});

describe('the dialog component', () => {
  const c = read('components/admin/admin-feedback.tsx');
  it('is an accessible modal: role, labels, Escape, focus trap, focus back, danger starts on Cancel', () => {
    for (const s of ['role="alertdialog"', 'aria-modal="true"', 'aria-labelledby="feed-title"', "e.key === 'Escape'", "e.key !== 'Tab'", 'back.current?.focus', 'data-cancel']) expect(c, s).toContain(s);
    expect(c).toContain("role={x.kind === 'error' ? 'alert' : 'status'}");
  });
  it('does no network, holds no key, and has both languages', () => {
    expect(c).not.toMatch(/fetch\(|adminApi|stellar|secret/i);
    for (const m of c.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in FEED, m[1]).toBe(true);
    for (const [k, v] of Object.entries(FEED)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
  });
  it('the page mounts it once, with a skip link, a main landmark target and a title per section', () => {
    const p = read('app/admin/page.tsx');
    expect(p).toContain('<FeedbackProvider>'); expect(p).toContain('</FeedbackProvider>');
    expect(p).toContain('href="#admin-main"'); expect(p).toContain('id="admin-main"');
    expect(p).toContain('document.title = `${tabLabel(tab, lang)} · RE Global`');
  });
  it('money and blocking actions use it: share refunds and bans', () => {
    expect(read('components/admin/holdings-panel.tsx')).toContain('fb.confirm');
    expect(read('components/admin/users-tab.tsx')).toContain('fb.confirm');
  });
});
