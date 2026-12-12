import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { StrKey } from '@stellar/stellar-sdk';
import { arbitersFromChain } from '@/lib/deployed-contracts';
import { DEPC } from '@/lib/admin-panels-i18n';
import type { Settings } from '@/lib/instance-state';

const read = (p: string) => readFileSync(p, 'utf8');
const K = (n: number) => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const reg = { arbiters: [K(1), K(2), K(3)], threshold: 2 };
const live = (a: string[], th: number, queued: Settings['queued'] = null): Settings => ({ arbiters: a, threshold: th, queued });

describe('taking the arbiters and the quorum from the network into the registry', () => {
  it('only a deal contract holds them in the registry', () => {
    for (const k of ['shares', 'escrow', 'registry'] as const) expect(arbitersFromChain(k, reg, live([K(1), K(2), K(3)], 2))).toEqual({ ok: false, reason: 'not_deal' });
  });
  it('a read that did not give both the arbiters and the quorum changes nothing', () => {
    expect(arbitersFromChain('deal', reg, null)).toEqual({ ok: false, reason: 'unread' });
    expect(arbitersFromChain('deal', reg, { arbiters: null, threshold: 2, queued: null })).toEqual({ ok: false, reason: 'unread' });
    expect(arbitersFromChain('deal', reg, { arbiters: [K(1)], threshold: null, queued: null })).toEqual({ ok: false, reason: 'unread' });
  });
  it('settings that the contract rules would refuse are not recorded', () => {
    expect(arbitersFromChain('deal', reg, live([K(1), K(1)], 1)).ok).toBe(false);
    expect(arbitersFromChain('deal', reg, live([K(1), K(2)], 3))).toEqual({ ok: false, reason: 'invalid' });
    expect(arbitersFromChain('deal', reg, live([], 1))).toEqual({ ok: false, reason: 'invalid' });
  });
  it('the same set in any order is not a change; a different member or quorum is', () => {
    expect(arbitersFromChain('deal', reg, live([K(3), K(1), K(2)], 2))).toMatchObject({ ok: true, changed: false });
    expect(arbitersFromChain('deal', reg, live([K(1), K(2), K(3)], 3))).toMatchObject({ ok: true, changed: true, threshold: 3 });
    expect(arbitersFromChain('deal', reg, live([K(1), K(2), K(4)], 2))).toMatchObject({ ok: true, changed: true, arbiters: [K(1), K(2), K(4)] });
  });
  it('it records what is live now, and says when a change is waiting (the waiting change is not recorded)', () => {
    const r = arbitersFromChain('deal', reg, live([K(1), K(2), K(3)], 2, { arbiters: [K(1), K(2), K(5)], threshold: 2, eta: 1 }));
    expect(r).toMatchObject({ ok: true, changed: false, waiting: true, arbiters: [K(1), K(2), K(3)] });
    expect(arbitersFromChain('deal', reg, live([K(1), K(2), K(3)], 2))).toMatchObject({ waiting: false });
  });
});

describe('the route, the server file and the screen', () => {
  it('the action reads the network, records only through the registry file and writes the audit log', () => {
    const r = read('app/api/admin/deployed-contracts/route.ts');
    expect(r).toContain("body.action === 'arbiters'"); expect(r).toContain('readSettings(id)'); expect(r).toContain('arbitersFromChain(');
    expect(r).toContain("logAdmin('deployedcontracts.arbiters'"); expect(r).toContain('setDeployedArbiters(');
    expect(r).not.toMatch(/sendTransaction|signTransaction|Keypair|simulateTransaction/);
  });
  it('the server function updates only the arbiters, the quorum and the stamp, inside a transaction, and only a listed contract', () => {
    const s = read('lib/deployed-contracts-server.ts');
    const f = s.slice(s.indexOf('export async function setDeployedArbiters'));
    expect(f).toContain('runTransaction'); expect(f).toContain('.exists'); expect(f).toContain('tx.update(r, { arbiters, threshold, updatedAt: at, updatedBy: by })');
  });
  it('the button is only on a deal contract and has its words in both languages', () => {
    const p = read('components/admin/deployed-contracts-panel.tsx');
    expect(p).toMatch(/r\.kind === 'deal' && <Btn[\s\S]{0,120}?action: 'arbiters'/);
    for (const k of ['readArbiters', 'arbitersSaved'] as const) { expect(DEPC[k].ar.length, k).toBeGreaterThan(3); expect(/\p{Script=Arabic}/u.test(DEPC[k].en), k).toBe(false); }
  });
});
