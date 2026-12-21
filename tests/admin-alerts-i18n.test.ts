import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALERTS, fill, type Bi } from '@/lib/admin-panels-i18n';
import { buildAttention, type AttentionInput } from '@/lib/attention-rules';
import { buildReadiness, GROUP_LABELS, type ReadinessInput } from '@/lib/launch-readiness';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
const dict = ALERTS as Record<string, Bi>;
const ar = (key: string, vars = {}) => fill(dict[key].ar, vars);

// Every rule fires at once, so every item and its numbers can be compared with the dictionary.
const worst: AttentionInput = {
  env: { PI_API_KEY: false, PI_ISSUER_SECRET_KEY: false, PI_ISSUER_PUBLIC_KEY: false, ADMIN_SESSION_SECRET: false, ADMIN_TOTP_SECRET: false, ADMIN_PIN_STRONG: false, ADMIN_ALERT_EMAIL: false, CRON_SECRET: false },
  usdProperties: 3, piRateSet: false, pendingPayouts: { count: 2, amount: 12.345 }, review: { bookings: 1, holdings: 2, transfers: 3 },
  shareMismatches: ['A', 'B', 'C', 'D'], openReports: 4, incompleteListings: 5, cardOrdersToHandOver: 6, cardRefunds: 7, cardContractsUnanchored: 8,
  cardOrdersWithoutContract: 9, kycPending: 10, kycOldestHours: 5, complianceLate: 11, cardSandboxOn: true, latePayouts: { count: 3, amount: 40.5 }, contractTtl: { count: 2, minDays: 5 },
};

describe('the alerts tab: Arabic and English', () => {
  it('both languages filled, English without Arabic letters, same {placeholders}', () => {
    for (const [k, v] of Object.entries(ALERTS)) {
      expect(v.ar.length, `${k} ar`).toBeGreaterThan(0);
      expect(v.en.length, `${k} en`).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
      expect(placeholders(v.en), `${k} placeholders`).toBe(placeholders(v.ar));
    }
  });
  it('the Arabic of every attention item is exactly what the server says', () => {
    const items = [
      ...buildAttention(worst),
      ...buildAttention({ ...worst, complianceLate: 0, complianceSoon: 2 }).filter((i) => i.id === 'compliance-soon'),
      ...(['low_balance', 'not_found', 'mismatch', 'bad_secret'] as const).flatMap((c) => buildAttention({ ...worst, chainAccount: c }).filter((i) => i.id === 'chain-account')),
    ];
    for (const it of items) {
      const key = it.id === 'chain-account' ? `a_chain-account_${it.vars?.kind}` : `a_${it.id}`;
      expect(key in dict, key).toBe(true);
      const v: Record<string, string | number> = { ...(it.vars ?? {}) };
      if (it.id === 'kyc-pending') { v.age = ar('kycAgeHours', { h: Number(v.h) }); v.late = ''; }
      // The list of property names is joined with a plain comma on the screen; the e-mail sentence uses the Arabic comma.
      if (it.id === 'share-mismatch') v.titles = String(v.titles).replace(/, /g, String.fromCharCode(0x60c) + ' ');
      expect(ar(key, v), key).toBe(it.text);
    }
    expect(new Set(buildAttention(worst).map((i) => i.id)).size).toBe(buildAttention(worst).length);
  });
  it('the age and the lateness of a waiting identity request are worded in both languages', () => {
    const slow = buildAttention({ ...worst, kycOldestHours: 90 }).find((i) => i.id === 'kyc-pending')!;
    expect(slow.vars?.late).toBe(1);
    expect(slow.text).toBe(ar('a_kyc-pending', { n: 10, age: ar('kycAgeDays', { d: 3 }), late: ar('kycLate') }));
    const quick = buildAttention({ ...worst, kycOldestHours: 5 }).find((i) => i.id === 'kyc-pending')!;
    expect(quick.text).toBe(ar('a_kyc-pending', { n: 10, age: ar('kycAgeHours', { h: 5 }), late: '' }));
  });
  it('the Arabic of every launch check is exactly what the server says', () => {
    const bad: ReadinessInput = {
      env: { PI_API_KEY: false, PI_ISSUER_SECRET_KEY: false, PI_ISSUER_PUBLIC_KEY: false, ADMIN_SESSION_SECRET: false, ADMIN_TOTP_SECRET: false, ADMIN_PIN_STRONG: false, ADMIN_ALERT_EMAIL: false, CRON_SECRET: false, EMAIL_CONFIGURED: false, FIREBASE_WEB_CONFIG: false, CUSTOM_DOMAIN: false, REGISTRY_CONTRACT_ID: false },
      cardSandboxOn: true, platformMode: 'SOFT_LAUNCH', realCardProvider: false, kycByCompany: false,
      moneyPlanSaved: false, contractsLabOk: false, contractsAuditOk: false, visibleProperties: 0, incompleteListings: 1, usdProperties: 1, piRateSet: false, reviewCases: 1, shareMismatches: 1, kycPending: 1, kycOldestHours: 90,
    };
    for (const input of [bad, { ...bad, kycByCompany: true, platformMode: 'LIVE' as const }, { ...bad, platformMode: 'SANDBOX' as const }]) {
      for (const c of buildReadiness(input)) {
        const base = c.id === 'kyc-mode' ? `c_kyc-mode_${c.vars?.company ? 'company' : 'manual'}` : `c_${c.id}`;
        expect(`${base}_t` in dict, `${base}_t`).toBe(true);
        expect(`${base.replace(/_(company|manual)$/, '')}_f` in dict, `${c.id} fix`).toBe(true);
        const mode = String(c.vars?.mode ?? '');
        expect(ar(`${base}_t`, c.id === 'platform-mode' ? { mode: ar(`mode_${mode}`) } : {}), `${base}_t`).toBe(c.title);
        expect(ar(`c_${c.id}_f`), `${c.id} fix`).toBe(c.fix);
      }
    }
  });
  it('every area of the readiness list has a name', () => {
    for (const g of Object.keys(GROUP_LABELS)) {
      expect(`group_${g}` in dict, g).toBe(true);
      expect(ar(`group_${g}`)).toBe(GROUP_LABELS[g as keyof typeof GROUP_LABELS]);
    }
  });
  it('both panels read the language, keep no Arabic letters in their code, and only ask for texts that exist', () => {
    for (const file of ['components/admin/attention-panel.tsx', 'components/admin/readiness-panel.tsx']) {
      const s = read(file);
      expect(s, file).toContain('useLabels(ALERTS)');
      expect(ARABIC.test(s.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')), `${file} still has Arabic text`).toBe(false);
      for (const m of s.matchAll(/\bt\('([A-Za-z_]+)'/g)) expect(m[1] in dict, `${file} asks for "${m[1]}"`).toBe(true);
    }
  });
});
