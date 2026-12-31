'use client';
import { qrp } from '@/lib/qr-pay-labels';
import { pay } from '@/lib/payment-labels';
import type { NavLanguage } from '@/lib/nav-i18n';

import { useState } from 'react';
import { piCreatePayment, piAuthenticate, bridgeActive } from '@/lib/pi-bridge';
import { ShoppingCart } from 'lucide-react';

interface SimplePiPaymentButtonProps {
  propertyId?: string;
  reAmount?: number;
  language?: NavLanguage;
  onSuccess?: (result: any) => void;
  onError?: (error: Error) => void;
  className?: string;
}

export function SimplePiPaymentButton({
  propertyId = 'default-property',
  reAmount = 1000,
  language = 'en',
  onSuccess,
  onError,
  className = '',
}: SimplePiPaymentButtonProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handlePayment = async () => {
    if (!bridgeActive() && (!window.Pi || typeof window.Pi.createPayment !== 'function')) {
      setErrorMessage(pay('piUnavailable', language));
      return;
    }

    setIsProcessing(true);
    setErrorMessage('');

    try {
      // Step 1: Authenticate with Pi Network to get accessToken
      const authResult = await piAuthenticate(['payments']);
      const accessToken = authResult.accessToken;
      const piUsername = authResult.user.username;
      console.log('[v0] Pi authenticated:', piUsername);

      // Step 2: Create intent
      const intentResponse = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/token-sale/create-intent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ reAmount, piUsername }),
      });

      if (!intentResponse.ok) {
        throw new Error('Failed to create payment intent');
      }

      const { intentId, piAmount } = await intentResponse.json();
      console.log('[v0] Intent created:', intentId, 'piAmount:', piAmount);

      // Step 3: Start Pi payment
      const paymentResult = await new Promise<{ paymentId: string; txid?: string; status: string }>(
        (resolve, reject) => {
          piCreatePayment(
            {
              amount: piAmount,
              memo: 'Property Purchase',
              metadata: { propertyId, intentId },
            },
            {
              onReadyForServerApproval: async (paymentId: string) => {
                console.log('[v0] Payment ready for approval:', paymentId);
                fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/token-sale/approve`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${accessToken}`,
                  },
                  body: JSON.stringify({ intentId, piPaymentId: paymentId, piUsername }),
                }).then(() => resolve({ paymentId, status: 'ready' }));
              },
              onReadyForServerCompletion: async (paymentId: string, txid: string) => {
                console.log('[v0] Payment completed:', paymentId, txid);
                fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/token-sale/complete`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${accessToken}`,
                  },
                  body: JSON.stringify({ intentId, piPaymentId: paymentId, txid, piUsername }),
                }).then(() => resolve({ paymentId, txid, status: 'completed' }));
              },
              onCancel: () => {
                console.log('[v0] Payment cancelled');
                reject(new Error('Payment cancelled by user'));
              },
              onError: (error: any) => {
                console.log('[v0] Payment error:', error);
                reject(error);
              },
            }
          );
        }
      );

      console.log('[v0] Payment successful:', paymentResult);
      setShowSuccess(true);
      if (onSuccess) onSuccess(paymentResult);

      setTimeout(() => {
        setShowSuccess(false);
        setIsProcessing(false);
      }, 3000);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Payment failed';
      console.log('[v0] Payment error caught:', errorMsg);
      setErrorMessage(language === 'en' ? errorMsg : `${pay('errorPrefix', language)}: ${errorMsg}`);
      setIsProcessing(false);
      if (onError && error instanceof Error) onError(error);
    }
  };

  if (showSuccess) {
    return (
      <button
        disabled
        className={`w-full py-3 px-4 rounded-lg font-semibold bg-green-500/20 text-green-400 border border-green-500/50 ${className}`}
      >
        {qrp('paySuccess', language)}
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <button
        onClick={handlePayment}
        disabled={isProcessing}
        className={`w-full py-3 px-4 rounded-lg font-semibold transition flex items-center justify-center gap-2 ${
          isProcessing
            ? 'bg-accent/50 text-accent-foreground/50 cursor-not-allowed'
            : 'bg-accent hover:bg-accent/90 text-accent-foreground'
        } ${className}`}
      >
        <ShoppingCart className="w-4 h-4" />
        {isProcessing ? (
          <span>{pay('processing', language)}</span>
        ) : (
          <span>{qrp('payWithPi', language)}</span>
        )}
      </button>
      {errorMessage && (
        <p className="text-sm text-red-500 text-center">{errorMessage}</p>
      )}
    </div>
  );
}
