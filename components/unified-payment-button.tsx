'use client';
import { pay } from '@/lib/payment-labels';
import { formatNumber } from '@/lib/format';
import type { NavLanguage } from '@/lib/nav-i18n';

import { useState } from 'react';
import Link from 'next/link';
import { isPiBrowser } from '@/lib/pi-env';
import { piCreatePayment, bridgeActive } from '@/lib/pi-bridge';
import { payMethod } from '@/lib/pay-method';
import { pm } from '@/lib/pay-method-labels';
import { CardPayButton } from '@/components/card-pay-button';
import { usePiAuth } from '@/contexts/pi-auth-context';
import { useStepUp } from '@/components/stepup-provider';
import { pk } from '@/lib/passkeys-i18n';
import { STEPUP_HEADER } from '@/lib/stepup-header';
import { ShoppingCart, Loader2, CheckCircle, AlertCircle } from 'lucide-react';

interface UnifiedPaymentButtonProps {
  propertyId: string;
  propertyTitle: string;
  price: number;
  transactionType: 'buy' | 'rent' | 'hotel' | 'invest' | 'tokenized' | 'resale';
  language: NavLanguage;
  currency: 'PI' | 'USD';
  amountPi?: number;
  booking?: { start: string; end: string; guests?: number };
  shares?: number;
  listingId?: string;
  disabled?: boolean;
  className?: string;
  onSuccess?: (result: any) => void;
  onError?: (error: Error) => void;
}

interface PaymentState {
  status: 'idle' | 'processing' | 'success' | 'error';
  message?: string;
}

export function UnifiedPaymentButton({
  propertyId,
  propertyTitle,
  price,
  transactionType,
  language,
  currency,
  amountPi,
  booking,
  shares,
  listingId,
  disabled = false,
  className = '',
  onSuccess,
  onError,
}: UnifiedPaymentButtonProps) {
  const { accessToken, isInitialized } = usePiAuth();
  const { ensureStepUp } = useStepUp();
  const [paymentState, setPaymentState] = useState<PaymentState>({ status: 'idle' });
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const isPiAvailable = true; // Check at payment time, not load time

  const getTransactionLabel = () => {
    return pay(transactionType, language);
  };

  const handlePayment = async () => {
    if (!bridgeActive() && (!window.Pi || typeof window.Pi.createPayment !== 'function')) {
      setPaymentState({
        status: 'error',
        message: pay('piUnavailable', language),
      });
      return;
    }

    // Accounts that asked for a fingerprint confirm it BEFORE the Pi sheet opens (a tap is needed for the device prompt).
    const stepUp = await ensureStepUp();
    if (!stepUp.ok) {
      setPaymentState({ status: 'error', message: pk(stepUp.reason === 'unsupported' ? 'needDevice' : 'notConfirmed', language) });
      return;
    }

    setPaymentState({ status: 'processing' });

    try {
      // Determine payment amount and memo based on transaction type
      let paymentAmount = 50;
      let paymentMemo = 'Property Payment';

      if (transactionType === 'buy') {
        paymentAmount = 1;
        paymentMemo = 'Property Purchase';
      }

      if (typeof amountPi === 'number' && amountPi > 0) paymentAmount = amountPi;

      console.log('[v0] Initiating Pi payment:', { amount: paymentAmount, memo: paymentMemo, type: transactionType });
      
      // Create payment with Pi.createPayment()
      const paymentResult = await new Promise<{ paymentId: string; txid?: string; status: string }>((resolve, reject) => {
        piCreatePayment(
          {
            amount: paymentAmount,
            memo: paymentMemo,
            metadata: {
              propertyId,
              transactionType,
              currency,
              ...(booking ? { booking: { start: booking.start, end: booking.end, ...(booking.guests ? { guests: booking.guests } : {}) } } : {}),
              ...(shares ? { shares } : {}),
              ...(listingId ? { listingId } : {}),
            },
          },
          {
            onReadyForServerApproval: async (paymentId: string) => {
              console.log('[RE] Approving payment:', paymentId);
              try {
                const approveRes = await fetch('/api/payments/approve', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken ?? ''}`, ...(stepUp.token ? { [STEPUP_HEADER]: stepUp.token } : {}) },
                  body: JSON.stringify({ paymentId }),
                });
                if (!approveRes.ok) {
                  const j = await approveRes.json().catch(() => ({}));
                  fetch('/api/payments/cancel', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken ?? ''}` },
                    body: JSON.stringify({ paymentId }),
                  }).catch(() => undefined);
                  reject(new Error(j?.error || 'Payment could not be approved'));
                  return;
                }
                console.log('[RE] Approved ✅');
                resolve({ paymentId, status: 'approved' });
              } catch (e) {
                console.error('[RE] Approval failed:', e);
                reject(e);
              }
            },
            onReadyForServerCompletion: async (paymentId: string, txid: string) => {
              console.log('[RE] Completing payment:', paymentId, txid);
              try {
                await fetch('/api/payments/complete', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken ?? ''}` },
                  body: JSON.stringify({ paymentId, txid }),
                });
                console.log('[RE] Completed ✅');

                // The server verifies the payment with Pi, signs the contract and records it.
                // Retry on transient failures; stop on definite rejections (4xx).
                let recorded = false;
                for (let attempt = 1; attempt <= 3; attempt++) {
                  try {
                    const signRes = await fetch(transactionType === 'resale' ? '/api/market/settle' : '/api/contracts/sign', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${accessToken ?? ''}`,
                      },
                      body: JSON.stringify(transactionType === 'resale' ? { paymentId, txid } : { propertyId, propertyTitle, paymentId, txid }),
                    });
                    if (signRes.ok) {
                      console.log('[RE] Contract signed and recorded ✅');
                      recorded = true;
                      break;
                    }
                    console.error('[RE] Contract signing request failed:', signRes.status);
                    if (signRes.status < 500 && signRes.status !== 409) break;
                  } catch (signError) {
                    console.error('[RE] Contract signing error:', signError);
                  }
                  await new Promise((r) => setTimeout(r, 1500 * attempt));
                }

                // Success is shown only for a purchase the server recorded.
                resolve({ paymentId, txid, status: recorded ? 'completed' : 'unrecorded' });
              } catch (e) {
                console.error('[RE] Completion failed:', e);
                reject(e);
              }
            },
            onCancel: async (paymentId: string) => {
              console.log('[v0] Payment cancelled by user:', paymentId);
              try {
                if (paymentId) {
                  await fetch('/api/payments/cancel', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken ?? ''}` },
                    body: JSON.stringify({ paymentId }),
                  });
                  console.log('[RE] Cancelled on Pi servers ✅');
                }
              } catch (e) {
                console.error('[RE] Failed to cancel on Pi servers:', e);
              }
              reject(new Error('Payment cancelled by user'));
            },
            onError: async (error: any, payment?: any) => {
              console.log('[v0] Payment error:', error);
              try {
                const paymentId = payment?.identifier;
                if (paymentId) {
                  await fetch('/api/payments/cancel', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken ?? ''}` },
                    body: JSON.stringify({ paymentId }),
                  });
                  console.log('[RE] Cancelled on Pi servers after error ✅');
                }
              } catch (e) {
                console.error('[RE] Failed to cancel on Pi servers after error:', e);
              }
              reject(error);
            },
          }
        );
      });

      console.log('[v0] Payment result:', paymentResult);
      if (paymentResult.status === 'unrecorded') {
        setPaymentState({ status: 'error', message: `${pay('notRecorded', language)} ${paymentResult.paymentId}` });
        return;
      }

      // Format success message based on transaction type
      let successMessage = pay('paidOk', language, paymentAmount);

      if (transactionType === 'buy') {
        successMessage = pay('purchaseOk', language);
      }

      setPaymentState({
        status: 'success',
        message: successMessage,
      });

      if (onSuccess) {
        onSuccess(paymentResult);
      }

      setTimeout(() => {
        setShowPaymentModal(false);
        setPaymentState({ status: 'idle' });
      }, 3000);
    } catch (error) {
      console.log('[v0] Payment exception:', error);
      const errorMessage = error instanceof Error ? error.message : 'Payment failed';
      setPaymentState({
        status: 'error',
        message: language === 'en' ? errorMessage : `${pay('errorPrefix', language)}: ${errorMessage}`,
      });

      if (onError && error instanceof Error) {
        onError(error);
      }
    }
  };

  const getButtonText = () => {
    if (paymentState.status === 'processing') {
      return pay('processing', language);
    }
    if (paymentState.status === 'success') {
      return pay('success', language);
    }
    return <>{getTransactionLabel()} <bdi dir="ltr" className="tabular-nums">π{price}</bdi></>;
  };

  const getButtonColor = () => {
    if (paymentState.status === 'success') return 'bg-green-600 hover:bg-green-700';
    if (paymentState.status === 'error') return 'bg-red-600 hover:bg-red-700';
    return 'bg-accent hover:bg-accent/90';
  };

  const method = isInitialized ? payMethod({ inPiBrowser: isPiBrowser(), signedIn: Boolean(accessToken) }) : 'pi';
  if (method === 'signin') {
    return (
      <Link href="/login" className={`border border-accent text-accent py-2 px-3 rounded-lg font-semibold flex items-center justify-center text-sm w-full ${className}`}>
        {pm('signInToPay', language)}
      </Link>
    );
  }
  if (method === 'card-soon' || method === 'card') {
    return <CardPayButton propertyId={propertyId} transactionType={transactionType} language={language} className={className} booking={booking} />;
  }

  return (
    <>
      <button
        onClick={() => setShowPaymentModal(true)}
        disabled={disabled || paymentState.status === 'processing' || !isPiAvailable}
        className={`${getButtonColor()} text-accent-foreground py-2 px-3 rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm w-full ${className}`}
      >
        {paymentState.status === 'processing' && (
          <Loader2 className="w-4 h-4 animate-spin" />
        )}
        {paymentState.status === 'success' && (
          <CheckCircle className="w-4 h-4" />
        )}
        {paymentState.status !== 'processing' && paymentState.status !== 'success' && (
          <ShoppingCart className="w-4 h-4" />
        )}
        <span>{getButtonText()}</span>
      </button>

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-card border border-border rounded-xl p-6 max-w-sm w-full space-y-4 animate-in fade-in">
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-accent">
                {pay('confirmTitle', language)}
              </h2>
              <p className="text-muted-foreground text-sm">
                {pay('confirmSub', language)}
              </p>
            </div>

            <div className="bg-background/50 rounded-lg p-4 space-y-3 border border-border">
              <div className="flex justify-between items-start">
                <span className="text-muted-foreground text-sm">
                  {pay('property', language)}
                </span>
                <span className="font-semibold text-right line-clamp-2 ml-2">
                  {propertyTitle}
                </span>
              </div>

              <div className="flex justify-between items-center border-t border-border pt-3">
                <span className="text-muted-foreground text-sm">
                  {pay('txType', language)}
                </span>
                <span className="font-semibold text-accent capitalize">
                  {getTransactionLabel()}
                </span>
              </div>

              <div className="flex justify-between items-center border-t border-border pt-3">
                <span className="text-muted-foreground text-sm">
                  {pay('amount', language)}
                </span>
                <span className="font-bold text-xl text-accent">
                  {formatNumber(price, language)} {currency}
                </span>
              </div>
            </div>

            {/* Status Messages */}
            {paymentState.status === 'error' && (
              <div className="bg-red-600/10 border border-red-600/30 rounded-lg p-3 flex gap-2">
                <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-red-600">{paymentState.message}</p>
              </div>
            )}

            {paymentState.status === 'success' && (
              <div className="bg-green-600/10 border border-green-600/30 rounded-lg p-3 flex gap-2">
                <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-green-600">{paymentState.message}</p>
              </div>
            )}

            {paymentState.status === 'processing' && (
              <div className="bg-accent/10 border border-accent/30 rounded-lg p-3 flex gap-2 items-center justify-center">
                <Loader2 className="w-5 h-5 text-accent animate-spin" />
                <p className="text-sm text-accent">
                  {pay('processingPayment', language)}
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                onClick={() => setShowPaymentModal(false)}
                disabled={paymentState.status === 'processing'}
                className="border border-border text-foreground py-2 rounded-lg font-semibold hover:bg-background/50 transition disabled:opacity-50"
              >
                {pay('cancel', language)}
              </button>
              <button
                onClick={handlePayment}
                disabled={paymentState.status === 'processing' || paymentState.status === 'success'}
                className={`${getButtonColor()} text-accent-foreground py-2 rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2`}
              >
                {paymentState.status === 'processing' && (
                  <Loader2 className="w-4 h-4 animate-spin" />
                )}
                {paymentState.status === 'success' ? (
                  <>
                    <CheckCircle className="w-4 h-4" />
                    <span>{pay('done', language)}</span>
                  </>
                ) : (
                  <>
                    <ShoppingCart className="w-4 h-4" />
                    <span>{getTransactionLabel()} {pay('now', language)}</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-xs text-muted-foreground text-center">
              {pay('secured', language)}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
