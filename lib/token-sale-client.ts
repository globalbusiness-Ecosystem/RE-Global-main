// Browser side of the RE credits purchase: the two server steps of a Pi payment.
// "Success" means only one thing: the server accepted the completion. `fetch` does not reject on 4xx / 5xx,
// so every answer is checked here.

export type TokenSaleResult = { paymentId: string; txid: string; status: 'completed' };

export function tokenSaleCallbacks(o: {
  base: string;
  accessToken: string;
  intentId: string;
  piUsername: string;
  resolve: (r: TokenSaleResult) => void;
  reject: (e: Error) => void;
  fetchImpl?: typeof fetch;
}) {
  const send = async (step: 'approve' | 'complete', body: Record<string, unknown>) => {
    const res = await (o.fetchImpl ?? fetch)(`${o.base}/api/token-sale/${step}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${o.accessToken}` },
      body: JSON.stringify({ intentId: o.intentId, piUsername: o.piUsername, ...body }),
    });
    if (!res.ok) throw new Error(step === 'approve' ? 'Payment could not be approved' : 'Payment could not be completed');
  };
  const failed = (e: unknown) => o.reject(e instanceof Error ? e : new Error('Payment failed'));

  return {
    // Approval only lets the wallet continue: nothing is paid yet, so it never resolves.
    onReadyForServerApproval: (paymentId: string) => send('approve', { piPaymentId: paymentId }).catch(failed),
    onReadyForServerCompletion: (paymentId: string, txid: string) =>
      send('complete', { piPaymentId: paymentId, txid }).then(() => o.resolve({ paymentId, txid, status: 'completed' }), failed),
    onCancel: () => o.reject(new Error('Payment cancelled by user')),
    onError: failed,
  };
}
