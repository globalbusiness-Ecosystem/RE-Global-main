import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CARD_ORDERS, COMPLIANCE, DISTRIBUTIONS } from '@/lib/admin-panels-i18n';
import { INCIDENT_STATUS, REQUEST_KINDS, REQUEST_STATUS, SEVERITIES } from '@/lib/compliance';

const read = (p: string) => readFileSync(p, 'utf8');

// Some texts are chosen at run time from an id ("sev_high", "status_paid"), so each id the app can send needs a text.
describe('names picked by id exist in the dictionaries', () => {
  it('compliance: severities, incident states, request states and request kinds', () => {
    for (const s of SEVERITIES) expect(`sev_${s}` in COMPLIANCE, s).toBe(true);
    for (const s of INCIDENT_STATUS) expect(`inc_${s}` in COMPLIANCE, s).toBe(true);
    for (const s of REQUEST_STATUS) expect(`rq_${s}` in COMPLIANCE, s).toBe(true);
    for (const s of REQUEST_KINDS) expect(`kind_${s}` in COMPLIANCE, s).toBe(true);
  });
  it('card orders: every state, and every code the blockchain steps can return', () => {
    for (const s of ['paid', 'pending', 'failed', 'refunded']) expect(`status_${s}` in CARD_ORDERS, s).toBe(true);
    for (const c of ['anchor:account', 'anchor:rejected', 'anchor:network', 'anchor:bad_hash', 'registry:network', 'registry:rejected', 'registry:timeout', 'registry:bad_input']) expect(c.replace(':', '_') in CARD_ORDERS, c).toBe(true);
    for (const c of ['no_keys', 'bad_secret', 'mismatch', 'not_found', 'network', 'low_balance', 'ok']) expect(`check_${c}` in CARD_ORDERS, c).toBe(true);
    for (const c of ['not_configured', 'ok', 'not_ready', 'admin_mismatch', 'unreachable']) expect(`reg_${c}` in CARD_ORDERS, c).toBe(true);
  });
  it('distributions: every draft state', () => {
    for (const s of ['draft', 'cancelled', 'approving', 'approved']) expect(`status_${s}` in DISTRIBUTIONS, s).toBe(true);
  });
  it('the distribution text still says the approval is locked until the owner turns it on, and never promises a return', () => {
    expect(DISTRIBUTIONS.intro.en).toContain('PLATFORM_MODE');
    expect(DISTRIBUTIONS.intro.en).toContain('DISTRIBUTIONS_ENABLED');
    expect(JSON.stringify(DISTRIBUTIONS).toLowerCase()).not.toMatch(/guarantee|profit/);
  });
  it('the compliance text keeps the advice to check the deadlines with a lawyer', () => {
    expect(COMPLIANCE.intro.en.toLowerCase()).toContain('lawyer');
    expect(COMPLIANCE.intro.ar).toContain('محاميك');
  });
  it('the card orders panel keeps its helper names and the three endpoints', () => {
    const p = read('components/admin/card-orders-panel.tsx');
    for (const n of ['ANCHOR_HELP', 'CHECK_HELP', 'REGISTRY_HELP', '/api/admin/contracts/check', '/api/admin/contracts/anchor', '/api/admin/card-orders']) expect(p, n).toContain(n);
  });
});
