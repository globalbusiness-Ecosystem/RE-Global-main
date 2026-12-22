import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildReadiness, readinessSummary, type ReadinessInput } from '@/lib/launch-readiness';
import { ADMIN_PANELS_CHECK } from './readiness-contract-ttl.helper';

const src = (p: string) => readFileSync(p, 'utf8');
const base = {
  env: { PI_API_KEY: true, PI_ISSUER_SECRET_KEY: true, PI_ISSUER_PUBLIC_KEY: true, ADMIN_SESSION_SECRET: true, ADMIN_TOTP_SECRET: true, ADMIN_PIN_STRONG: true, ADMIN_ALERT_EMAIL: true, CRON_SECRET: true, EMAIL_CONFIGURED: true, FIREBASE_WEB_CONFIG: true, CUSTOM_DOMAIN: true, REGISTRY_CONTRACT_ID: true },
  cardSandboxOn: false, platformMode: 'SANDBOX', realCardProvider: true, kycByCompany: true, moneyPlanSaved: true, contractsLabOk: true, contractsAuditOk: true,
  visibleProperties: 1, incompleteListings: 0, usdProperties: 0, piRateSet: true, reviewCases: 0, shareMismatches: 0, kycPending: 0, kycOldestHours: 0,
} as unknown as ReadinessInput;

describe('contract storage time in the launch checklist', () => {
  it('blocks the launch when a contract is about to expire, and passes otherwise', () => {
    const find = (i: ReadinessInput) => buildReadiness(i).find((c) => c.id === 'contract-ttl')!;
    expect(find({ ...base, contractTtlOk: false })).toMatchObject({ ok: false, blocking: true, group: 'pi' });
    expect(find({ ...base, contractTtlOk: true }).ok).toBe(true);
    expect(find(base).ok).toBe(true);
    expect(readinessSummary(buildReadiness({ ...base, contractTtlOk: false })).ready).toBe(false);
  });
  it('is wired to the real alert and has both texts in the dictionary', () => {
    expect(src('lib/admin-readiness.ts')).toContain('contractTtlAlert()');
    expect(ADMIN_PANELS_CHECK('c_contract-ttl_t')).toBe(true);
    expect(ADMIN_PANELS_CHECK('c_contract-ttl_f')).toBe(true);
  });
});
