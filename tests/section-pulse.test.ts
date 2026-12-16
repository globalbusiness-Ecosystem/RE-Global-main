import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pulseFor, attentionSentence, PULSE_TABS, SHOWN } from '@/lib/section-pulse';
import { SECP, ALERTS } from '@/lib/admin-panels-i18n';
import type { AttentionItem } from '@/lib/attention-rules';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const mk = (id: string, level: 'bad' | 'warn', tab: AttentionItem['tab']): AttentionItem => ({ id, level, text: 'server ' + id, tab });
const items = [mk('a', 'warn', 'payments'), mk('b', 'bad', 'payments'), mk('c', 'warn', 'payments'), mk('d', 'warn', 'trust'), mk('e', 'bad', 'dashboard')];

describe('the section pulse numbers', () => {
  it('keeps only the alerts of the section, urgent ones first', () => {
    const p = pulseFor(items, 'payments');
    expect(p.total).toBe(3); expect(p.urgent).toBe(1);
    expect(p.top.map((x) => x.id)).toEqual(['b', 'a']);
    expect(p.rest).toBe(3 - SHOWN);
  });
  it('is calm for a section with nothing', () => {
    expect(pulseFor(items, 'users')).toEqual({ total: 0, urgent: 0, top: [], rest: 0 });
    expect(pulseFor([], 'payments').total).toBe(0);
  });
  it('an alert the dictionary does not know keeps the server text, a known one is translated', () => {
    const t = (k: string) => 'T:' + k;
    expect(attentionSentence(mk('zzz', 'warn', 'payments'), t, () => false)).toBe('server zzz');
    expect(attentionSentence(mk('payouts', 'warn', 'payments'), t, (k) => k === 'a_payouts')).toBe('T:a_payouts');
  });
  it('the identity alerts count for the identity section, not for Payments', () => {
    const base = [{ ...mk('kyc-pending', 'warn', 'trust') }, { ...mk('payouts', 'warn', 'payments') }];
    expect(pulseFor(base, 'trust').top.map((x) => x.id)).toEqual(['kyc-pending']);
    expect(pulseFor(base, 'payments').top.map((x) => x.id)).toEqual(['payouts']);
  });
});

describe('the pulse in the page', () => {
  const page = read('app/admin/page.tsx');
  it('shows above the sections that have alerts, from the list the page already reads', () => {
    expect(page).toContain('<SectionPulse items={alertItems} tab={tab} goto={go} />');
    expect(page).toContain('PULSE_TABS.includes(tab as never)');
    expect(page).toContain('setAlertItems(d.items as unknown as AttentionItem[])');
    expect(PULSE_TABS).toEqual(['payments', 'trust', 'properties', 'users', 'content']);
  });
  it('shows nothing until loaded, only reads, and has both languages with no Arabic in the English', () => {
    const c = read('components/admin/section-pulse.tsx');
    expect(c).toContain('if (!p) return null');
    expect(c).not.toMatch(/fetch\(|adminApi|stellar|secret/i);
    for (const m of c.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in SECP, m[1]).toBe(true);
    for (const [k, v] of Object.entries(SECP)) { expect(v.ar.length, k).toBeGreaterThan(1); expect(/\p{Script=Arabic}/u.test(v.en), k).toBe(false); }
    expect('a_payouts' in ALERTS).toBe(true);
  });
});
