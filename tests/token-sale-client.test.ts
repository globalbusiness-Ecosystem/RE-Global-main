import { describe, it, expect, vi } from 'vitest';
import { tokenSaleCallbacks } from '@/lib/token-sale-client';

function setup(answer: () => Promise<{ ok: boolean }>) {
  const resolve = vi.fn();
  const reject = vi.fn();
  const fetchImpl = vi.fn(answer) as unknown as typeof fetch;
  const cb = tokenSaleCallbacks({ base: 'https://b.example', accessToken: 't', intentId: 'i', piUsername: 'u', resolve, reject, fetchImpl });
  return { cb, resolve, reject, fetchImpl };
}
const ok = async () => ({ ok: true });
const refused = async () => ({ ok: false });
const offline = async (): Promise<{ ok: boolean }> => { throw new Error('offline'); };

describe('RE credits purchase: success only after the server accepted the completion', () => {
  it('an accepted approval is not a success yet', async () => {
    const { cb, resolve, reject } = setup(ok);
    await cb.onReadyForServerApproval('p1');
    expect(resolve).not.toHaveBeenCalled();
    expect(reject).not.toHaveBeenCalled();
  });
  it('an accepted completion resolves with the transaction', async () => {
    const { cb, resolve, fetchImpl } = setup(ok);
    await cb.onReadyForServerCompletion('p1', 'tx1');
    expect(resolve).toHaveBeenCalledWith({ paymentId: 'p1', txid: 'tx1', status: 'completed' });
    expect(vi.mocked(fetchImpl).mock.calls[0][0]).toBe('https://b.example/api/token-sale/complete');
  });
  it('a refused or unreachable step rejects and never resolves', async () => {
    for (const answer of [refused, offline]) {
      const { cb, resolve, reject } = setup(answer);
      await cb.onReadyForServerApproval('p1');
      await cb.onReadyForServerCompletion('p1', 'tx1');
      expect(resolve).not.toHaveBeenCalled();
      expect(reject).toHaveBeenCalledTimes(2);
    }
  });
});
