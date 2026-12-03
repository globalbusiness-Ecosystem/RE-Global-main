import { createHmac, timingSafeEqual } from 'node:crypto';

// How the CI proves a report is its own: HMAC-SHA256 over "<timestamp>.<body>" with a shared secret (LAB_REPORT_SECRET in Vercel
// and in the GitHub repository secrets). The timestamp stops an old report from being sent again.

export const MAX_SKEW_MS = 10 * 60 * 1000;
export const MAX_BODY_BYTES = 200_000;

export const sign = (secret: string, timestamp: string, body: string): string => createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

export function verify(secret: string, timestamp: string | null, signature: string | null, body: string, now = Date.now()): boolean {
  if (!secret || secret.length < 32 || !timestamp || !signature || !/^\d{13}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(now - Number(timestamp)) > MAX_SKEW_MS) return false;
  const a = Buffer.from(sign(secret, timestamp, body), 'hex');
  const b = Buffer.from(signature, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
