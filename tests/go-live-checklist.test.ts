import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ITEMS } from '@/lib/go-live';
import { FRESH_DAYS } from '@/lib/drill';
import { URGENT_DAYS, WARN_DAYS } from '@/lib/ttl';
import { GOLIVE } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const doc = read('docs/GO-LIVE-CHECKLIST.md');
const W = GOLIVE as Record<string, { ar: string; en: string }>;
const ADVICE = ['audit', 'properties_proven'];
const [blockers, advice] = doc.split('## تنبيه بس');

describe('the go-live checklist says what the screen and the code say', () => {
  it('has a section for each of the two kinds, and every item of the screen sits in the right one, once', () => {
    expect(advice).toBeTruthy(); expect(doc.split('## تنبيه بس').length).toBe(2);
    for (const id of ITEMS) {
      const title = W[`i_${id}`].ar;
      const [here, other] = ADVICE.includes(id) ? [advice, blockers] : [blockers, advice];
      expect(here, id).toContain(`### ${title}`);
      expect(other, id).not.toContain(title);
      expect(here.split(`### ${title}`).length, id).toBe(2);
    }
  });
  it('the two advice items really only warn in the code', () => {
    const src = read('lib/go-live.ts');
    expect(src).toContain("id: 'audit', state: i.audit ? 'ok' : 'warn'");
    expect(src).toContain("proven === total ? 'ok' : 'warn'");
  });
  it('the numbers in the text are the numbers in the code', () => {
    expect(doc).toContain(`أقل من ${URGENT_DAYS} أيام`); expect(doc).toContain(`أقل من ${WARN_DAYS} يوم`); expect(doc).toContain(`بعد ${FRESH_DAYS} يوم`);
    expect(read('contracts/deal/src/lib.rs')).toContain('pub const TIMELOCK_SECS: u64 = 48 * 60 * 60;'); expect(doc).toContain('48 ساعة');
  });
  it('points at things that exist: the runbook, the tab names and the button names', () => {
    expect(read('docs/EMERGENCY-RUNBOOK.md').length).toBeGreaterThan(100); expect(doc).toContain('docs/EMERGENCY-RUNBOOK.md');
    const tabs = read('components/admin/escrow-tab.tsx');
    for (const l of ['جاهزية الضمان', 'مسار العقار', 'العقود المفعّلة', 'صلاحية التخزين', 'الإيقاف الطارئ']) { expect(doc, l).toContain(l); expect(tabs, l).toContain(l); }
    const dict = read('lib/admin-panels-i18n.ts');
    for (const b of ['اقرأ المحكّمين والنصاب من الشبكة', 'اقرأ بصمة الكود من الشبكة']) { expect(doc, b).toContain(b); expect(dict, b).toContain(b); }
  });
  it('keeps the hints of the screen and the text of the document from drifting: the hint of each item shares its first words with the document', () => {
    for (const id of ITEMS) {
      const head = W[`h_${id}`].ar.slice(0, 20);
      expect(doc, id).toContain(head);
    }
  });
});
