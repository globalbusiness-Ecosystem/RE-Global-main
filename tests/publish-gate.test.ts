import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { publishBlockers, blockerText } from '@/lib/publish-gate';

const ok = { kind: 'deal', status: 'candidate', wasmHash: 'ab12', arbiters: ['GA', 'GB', 'GC'], threshold: 2 };

describe('publish gate', () => {
  it('lets a healthy deal contract through', () => {
    expect(publishBlockers(ok, 90)).toEqual([]);
    expect(publishBlockers(ok, null)).toEqual([]);
  });
  it('names every reason', () => {
    expect(publishBlockers({ ...ok, status: 'retired' }, 90)).toContain('retired');
    expect(publishBlockers({ ...ok, wasmHash: ' ' }, 90)).toContain('no_hash');
    expect(publishBlockers({ ...ok, arbiters: ['GA', 'GA', 'GB'] }, 90)).toContain('few_arbiters');
    expect(publishBlockers({ ...ok, threshold: 1 }, 90)).toContain('bad_threshold');
    expect(publishBlockers({ ...ok, threshold: 4 }, 90)).toContain('bad_threshold');
    expect(publishBlockers(ok, 12)).toEqual(['low_ttl']);
    expect(publishBlockers(ok, 0)).toEqual(['low_ttl']);
  });
  it('other kinds do not need arbiters', () => {
    expect(publishBlockers({ kind: 'shares', status: 'test', wasmHash: 'ab', arbiters: [], threshold: 0 }, 60)).toEqual([]);
  });
  it('the message lists the reasons', () => {
    expect(blockerText(['no_hash', 'low_ttl'])).toMatch(/wasm hash.*extend/);
  });
  it('the route gates publishing only, keeps hiding free, and still logs', () => {
    const r = readFileSync('app/api/admin/deployed-contracts/route.ts', 'utf8');
    expect(r).toMatch(/if \(body\.visibility === 'public'\) \{[\s\S]*publishBlockers\(row, days\)[\s\S]*409/);
    expect(r.indexOf('publishBlockers(row, days)')).toBeLessThan(r.indexOf('setDeployedVisibility(id, body.visibility'));
    expect(r).toContain("logAdmin('deployedcontracts.visibility'");
  });
});
