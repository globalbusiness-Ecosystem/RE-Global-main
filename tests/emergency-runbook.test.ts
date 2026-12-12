import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ACTIONS } from '@/lib/emergency';
import { FRESH_DAYS } from '@/lib/drill';
import { EMRG } from '@/lib/admin-panels-i18n';
import { parseEntryPoints } from '../scripts/audit-surface-lib.mjs';

const read = (p: string) => readFileSync(p, 'utf8');
const doc = read('docs/EMERGENCY-RUNBOOK.md');
const W = EMRG as Record<string, { ar: string; en: string }>;

describe('the emergency runbook says what the screen and the contracts say', () => {
  it('names every action the way the screen does', () => {
    for (const a of ACTIONS) expect(doc, a).toContain(W[`a_${a}`].ar);
  });
  it('says what keeps working after a pause, in the words of the screen and the contract comments', () => {
    expect(doc).toContain('بيفضل شغّال دايماً: الموافقة والتحرير والاسترداد والنزاع والحسم وانتهاء النزاع والإلغاء.');
    expect(W.k_pause_deal.ar).toContain('الموافقة والتحرير والاسترداد والنزاع والحسم وانتهاء النزاع والإلغاء');
    expect(doc).toContain('السحب (claim) بيفضل شغّال دايماً.');
    const deal = Object.fromEntries(parseEntryPoints(read('contracts/deal/src/lib.rs')).map((e) => [e.name, e]));
    const shares = Object.fromEntries(parseEntryPoints(read('contracts/shares/src/lib.rs')).map((e) => [e.name, e]));
    expect(deal.set_paused.doc).toContain('Approve, release, refund, dispute, resolve, expire and cancel always work.');
    expect(shares.set_paused.doc).toContain('Claiming always works.');
  });
  it('has the signing steps in the order of the script, with the validity the script uses', () => {
    const steps = ['arbiter-sign.mjs prepare', 'arbiter-sign.mjs show', 'arbiter-sign.mjs sign', 'arbiter-sign.mjs check', 'arbiter-sign.mjs submit'];
    let at = -1; for (const s of steps) { const i = doc.indexOf(s); expect(i, s).toBeGreaterThan(at); at = i; }
    const script = read('scripts/arbiter-sign.mjs');
    expect(script).toContain("flag('--ledgers') ?? 2880"); expect(doc).toContain('2880');
    expect(script).toContain('ledgers > 100000'); expect(doc).toContain('100000');
    for (const w of ['prepare', 'show', 'sign', 'check', 'submit']) expect(script, w).toContain(`cmd === '${w}'`);
  });
  it('the numbers match the code: the drill lasts as long as the go-live list counts it, and a change waits 48 hours', () => {
    expect(doc).toContain(`${FRESH_DAYS} يوم`);
    expect(read('contracts/deal/src/lib.rs')).toContain('pub const TIMELOCK_SECS: u64 = 48 * 60 * 60;');
    expect(doc).toContain('48 ساعة');
  });
  it('the tabs it points to are tabs of the escrow section, under the names the screen shows', () => {
    const tab = read('components/admin/escrow-tab.tsx');
    for (const label of ['الإيقاف الطارئ', 'صلاحية التخزين', 'العقود المفعّلة', 'جاهزية الضمان']) {
      expect(doc, label).toContain(label); expect(tab, label).toContain(`label: '${label}'`);
    }
  });
  it('says plainly that it builds commands and sends nothing', () => { expect(doc).toContain('مبتبعتش حاجة ومفيهاش مفاتيح'); });
});
