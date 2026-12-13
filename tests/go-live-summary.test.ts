import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ITEMS, summarize, type Item } from '@/lib/go-live';
import { GOLIVE } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const W = GOLIVE as Record<string, { ar: string; en: string }>;
const it_ = (id: Item['id'], state: Item['state'], which?: string[]): Item => ({ id, state, ...(which ? { which } : {}) });

describe('the short summary on top of the go-live page', () => {
  it('counts what is done out of what applies (items that do not apply are left out), and lists the red and the orange ones in the order of the page', () => {
    const s = summarize([it_('report_open', 'ok'), it_('report_received', 'bad'), it_('contract_deal', 'na'), it_('arbiters_sound', 'warn'), it_('storage_alive', 'bad'), it_('audit', 'warn'), it_('drill_done', 'ok')]);
    expect(s).toMatchObject({ total: 6, ok: 2, bad: ['report_received', 'storage_alive'], warn: ['arbiters_sound', 'audit'] });
  });
  it('the next step is the first red item; with none red, the first orange one; with none, nothing', () => {
    expect(summarize([it_('report_open', 'warn'), it_('report_received', 'bad', ['CAAA…BBBB'])]).next).toEqual(it_('report_received', 'bad', ['CAAA…BBBB']));
    expect(summarize([it_('report_open', 'ok'), it_('audit', 'warn')]).next?.id).toBe('audit');
    expect(summarize([it_('report_open', 'ok'), it_('audit', 'na')]).next).toBeNull();
  });
  it('an empty list is not a success story: nothing counted, nothing next', () => {
    expect(summarize([])).toEqual({ total: 0, ok: 0, bad: [], warn: [], next: null });
  });
  it('the page shows a progress bar with its numbers, the next step with its hint, and the contracts, using the shared number format', () => {
    const p = read('components/admin/go-live-panel.tsx');
    expect(p).toContain('summarize(r.items)'); expect(p).toContain('role="progressbar"'); expect(p).toContain('aria-valuenow={sm.ok}');
    expect(p).toContain("t('sum_next')"); expect(p).toContain('formatNumber(');
    expect(p).not.toMatch(/toLocale\w*\(/);
  });
  it('has its words in both languages, and every item still has a name and a hint', () => {
    for (const k of ['sum_progress', 'sum_next', 'sum_done']) { expect(W[k].ar.length, k).toBeGreaterThan(2); expect(/\p{Script=Arabic}/u.test(W[k].en), k).toBe(false); }
    expect(W.sum_progress.ar).toContain('{n}'); expect(W.sum_progress.ar).toContain('{of}'); expect(W.sum_progress.en).toContain('{n}'); expect(W.sum_progress.en).toContain('{of}');
    for (const id of ITEMS) { expect(W[`i_${id}`], id).toBeTruthy(); expect(W[`h_${id}`], id).toBeTruthy(); }
  });
});
