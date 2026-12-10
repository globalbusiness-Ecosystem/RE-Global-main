import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CONTRACT_VIEW_LABELS, cv } from '@/lib/contract-view-labels';
import { FACTS, protectionVars, protectionsFor, type ProtectionId } from '@/lib/protections';

const read = (p: string) => readFileSync(p, 'utf8');
const DEAL = read('contracts/deal/src/lib.rs');
const SHARES = read('contracts/shares/src/lib.rs');
const LANGS = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;
const ALL: ProtectionId[] = ['locked', 'refund', 'dispute', 'majority', 'expiry', 'fee', 'immutable', 'timelock', 'supply'];

/** A number constant of a Rust contract, e.g. `pub const X: u64 = 180 * 24 * 60 * 60;` (digits, `_` and `*` only, so nothing else is ever evaluated). */
function rustConst(src: string, name: string): number {
  const m = src.match(new RegExp(`pub const ${name}: [a-z0-9]+ = ([0-9_ *]+);`));
  if (!m) throw new Error(`constant ${name} not found`);
  return m[1].replace(/_/g, '').split('*').map((x) => Number(x.trim())).reduce((a, b) => a * b, 1);
}

describe('the numbers promised to people are the numbers in the contracts', () => {
  it('fee cap, longest deadline, timelock and dispute expiry', () => {
    expect(rustConst(DEAL, 'MAX_FEE_BPS') / 100).toBe(FACTS.maxFeePct);
    expect(rustConst(DEAL, 'MAX_DEADLINE_SECS') / 86400).toBe(FACTS.maxDeadlineDays);
    expect(rustConst(DEAL, 'TIMELOCK_SECS') / 3600).toBe(FACTS.timelockHours);
    expect(rustConst(SHARES, 'TIMELOCK_SECS') / 3600).toBe(FACTS.timelockHours);
    expect(rustConst(DEAL, 'DISPUTE_EXPIRY_SECS') / 86400).toBe(FACTS.disputeExpiryDays);
  });
});

describe('the claims are true of the code', () => {
  it('neither contract can be upgraded, and the shares contract can neither mint nor burn', () => {
    expect(DEAL).not.toContain('update_current_contract_wasm');
    expect(SHARES).not.toContain('update_current_contract_wasm');
    expect(SHARES).not.toMatch(/pub fn (mint|burn)\b/);
  });
  it('a deal can be disputed only before its deadline, and refunded by the buyer only after it', () => {
    expect(DEAL).toMatch(/pub fn dispute[\s\S]*?Error::TooLate/);
    expect(DEAL).toMatch(/pub fn refund[\s\S]*?Error::TooEarly/);
  });
  it('anyone may split a stale dispute, with no signature needed, and the split is half and half', () => {
    const body = DEAL.slice(DEAL.indexOf('pub fn expire_dispute'), DEAL.indexOf('pub fn cancel('));
    expect(body).not.toContain('require_auth');
    expect(body).toContain('frozen / 2');
  });
  it('only the changes that can raise risk are queued behind the timelock', () => {
    for (const f of ['queue_token', 'queue_arbiters']) expect(DEAL).toContain(`pub fn ${f}`);
    expect(DEAL).toMatch(/pub fn apply_arbiters[\s\S]*?TooEarly/);
  });
});

describe('which protections each kind of contract shows', () => {
  it('a deal shows the full list, and a majority only when at least two must sign', () => {
    expect(protectionsFor('deal', 2)).toEqual(['locked', 'refund', 'dispute', 'majority', 'expiry', 'fee', 'immutable', 'timelock']);
    expect(protectionsFor('deal', 1)).not.toContain('majority');
  });
  it('shares show only what the shares contract really does', () => {
    expect(protectionsFor('shares', 2)).toEqual(['immutable', 'supply', 'timelock']);
  });
  it('other kinds show nothing', () => {
    for (const k of ['escrow', 'registry', '']) expect(protectionsFor(k, 3)).toEqual([]);
  });
});

describe('the words', () => {
  it('every protection and the title exist in all seven languages, with every placeholder filled', () => {
    const vars = protectionVars(2, 3);
    for (const id of ALL) for (const l of LANGS) {
      const key = `p_${id}` as keyof typeof CONTRACT_VIEW_LABELS;
      expect(CONTRACT_VIEW_LABELS[key], key).toBeTruthy();
      const text = cv(key, l, vars);
      expect(text.trim().length, `${key}.${l}`).toBeGreaterThan(10);
      expect(text, `${key}.${l}`).not.toMatch(/[{}]/);
    }
    for (const l of LANGS) expect(cv('protectTitle', l).length).toBeGreaterThan(2);
  });
  it('the numbers appear in the sentences that promise them', () => {
    const v = protectionVars(2, 3);
    for (const l of LANGS) {
      expect(cv('p_fee', l, v)).toContain(String(FACTS.maxFeePct));
      expect(cv('p_refund', l, v)).toContain(String(FACTS.maxDeadlineDays));
      expect(cv('p_expiry', l, v)).toContain(String(FACTS.disputeExpiryDays));
      expect(cv('p_timelock', l, v)).toContain(String(FACTS.timelockHours));
      expect(cv('p_majority', l, v)).toMatch(/2/);
    }
  });
  it('each language is written in its own script (English has no Arabic letters)', () => {
    expect(/\p{Script=Arabic}/u.test(cv('p_locked', 'en'))).toBe(false);
    expect(/\p{Script=Arabic}/u.test(cv('p_locked', 'ar'))).toBe(true);
    expect(/\p{Script=Arabic}/u.test(cv('p_locked', 'ur'))).toBe(true);
  });
});

describe('where it appears', () => {
  it('the guard card on every property screen and the public verification page both show it', () => {
    expect(read('components/guard-card.tsx')).toContain('<ProtectionList info={info} language={language} />');
    expect(read('app/verify/chain/[contractId]/page.tsx')).toContain('<ProtectionList info={info} language={lang} />');
  });
  it('the list shows no signer address and needs no script to open', () => {
    const s = read('components/protection-list.tsx');
    expect(s).toContain('<details'); expect(s).not.toMatch(/arbiters|use client/);
  });
});
