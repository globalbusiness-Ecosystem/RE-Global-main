import { describe, it, expect, vi, beforeEach } from 'vitest';

const T = (m: number) => ({ toMillis: () => m });
const db: { lines: Map<string, any>; contracts: Map<string, any>; referrals: Map<string, any>; partners: Map<string, any>; settings: any } = {
  lines: new Map(), contracts: new Map(), referrals: new Map(), partners: new Map(), settings: null,
};
vi.mock('server-only', () => ({}));
vi.mock('@/lib/referrals-server', () => ({ referralStats: async () => ({ invited: 0, qualified: 0, referredBy: false }) }));
vi.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => T(Date.now()), fromMillis: (m: number) => T(m) } }));
vi.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = name === 'contracts' ? db.contracts.get(id) : name === 'referrals' ? db.referrals.get(id) : name === 'partners' ? db.partners.get(id) : name === 'settings' ? db.settings : undefined;
          return { exists: !!data, data: () => data };
        },
        create: async (data: any) => { if (db.lines.has(id)) throw new Error('exists'); db.lines.set(id, data); },
      }),
      where: (_f: string, _op: string, v: string) => ({
        limit: () => ({ get: async () => ({ docs: [...db.lines.values()].filter((l) => l.partner === v).map((l) => ({ data: () => l })) }) }),
      }),
    }),
  },
}));

const line = (status = 'accrued') => ({ partner: 'pat', status, rate: 2 });

describe('commission rate follows the partner level', () => {
  beforeEach(() => {
    db.lines.clear(); db.contracts.clear(); db.referrals.clear(); db.partners.clear();
    db.settings = { enabled: true, rates: { broker: 2, developer: 0, investor: 0, sales: 0 }, tiers: { silverAt: 3, goldAt: 6, silverBonus: 1, goldBonus: 2 } };
    db.referrals.set('friend', { username: 'friend', referredBy: 'pat' });
    db.partners.set('pat', { role: 'broker', status: 'approved', approvedAt: T(1000) });
    db.contracts.set('pay1', { buyerUsername: 'friend', status: 'completed', type: 'buy', amount: 1000, currency: 'EGP', contractId: 'C-1', createdAt: T(5000) });
  });
  it('a new partner earns the base rate', async () => {
    const { accrueForContract } = await import('@/lib/partners-server');
    expect(await accrueForContract('pay1', 9000)).toBe(true);
    expect(db.lines.get('pay1')).toMatchObject({ rate: 2, amount: 20 });
  });
  it('silver adds its bonus, voided lines are not counted', async () => {
    for (let i = 0; i < 3; i++) db.lines.set('old' + i, line());
    db.lines.set('v', line('void'));
    const { accrueForContract } = await import('@/lib/partners-server');
    await accrueForContract('pay1', 9000);
    expect(db.lines.get('pay1')).toMatchObject({ rate: 3, amount: 30 });
  });
  it('gold adds the larger bonus', async () => {
    for (let i = 0; i < 6; i++) db.lines.set('old' + i, line('paid'));
    const { accrueForContract } = await import('@/lib/partners-server');
    await accrueForContract('pay1', 9000);
    expect(db.lines.get('pay1')).toMatchObject({ rate: 4, amount: 40 });
  });
  it('a stored document without levels changes nothing', async () => {
    db.settings = { enabled: true, rates: { broker: 2, developer: 0, investor: 0, sales: 0 } };
    for (let i = 0; i < 40; i++) db.lines.set('old' + i, line());
    const { accrueForContract } = await import('@/lib/partners-server');
    await accrueForContract('pay1', 9000);
    expect(db.lines.get('pay1')).toMatchObject({ rate: 2 });
  });
});
