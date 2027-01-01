import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { getPiUsdRate } from '@/lib/pricing';
import { ordersWithoutContract } from '@/lib/card-contract';
import { isUsdPegged } from '@/lib/payment-rules';
import { buildAttention, latePayoutsOf, type AttentionInput } from '@/lib/attention-rules';
import { shareMismatches } from '@/lib/share-rules';
import { isStrongPin } from '@/lib/pin-strength';
import { countIncomplete } from '@/lib/listing-quality';
import { checkPlatformAccount } from '@/lib/chain-check';
import { complianceCounts } from '@/lib/compliance-store';
import { contractTtlAlert } from '@/lib/ttl-alert-server';
import { problemsOf } from '@/lib/reconciliation';
import { lastReport } from '@/lib/reconciliation-server';

const has = (k: string) => !!process.env[k];
const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;

// Reads the few numbers the admin dashboard needs. Only flags and counts leave this function, never values of secrets.
export async function gatherAttention() {
  const db = adminDb;
  const [props, rate, payouts, rb, rh, rt, confirmed] = await Promise.all([
    db.collection('properties').select('currency', 'title', 'sharesSold', 'hidden', 'image', 'images', 'price', 'lat', 'lng').get(),
    getPiUsdRate().catch(() => null),
    db.collection('payouts').where('status', '==', 'pending').limit(500).get(),
    count(db.collection('bookings').where('status', '==', 'review')),
    count(db.collection('share_holdings').where('status', '==', 'review')),
    count(db.collection('share_transfers').where('status', '==', 'review')),
    db.collection('share_holdings').where('status', '==', 'confirmed').select('propertyId', 'shares', 'status').get(),
  ]);
  const cardOrders = await db.collection('card_orders').where('status', '==', 'paid').limit(200).get().catch(() => ({ docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] }));
  const kycDocs = await db.collection('kyc').where('status', '==', 'pending').select('submittedAt').limit(500).get().catch(() => ({ docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] }));
  const kycPending = kycDocs.docs.length;
  const oldest = kycDocs.docs.map((d) => d.data().submittedAt?.toMillis?.() as number | undefined).filter((n): n is number => typeof n === 'number').sort((a, b) => a - b)[0];
  const kycOldestHours = oldest ? Math.max(0, (Date.now() - oldest) / 3_600_000) : 0;
  const cardOrdersWithoutContract = await ordersWithoutContract().then((x) => x.length).catch(() => 0);
  const cardContractsUnanchored = (await Promise.all([
    count(db.collection('signed_contracts').where('paymentMethod', '==', 'card').where('txid', '==', '')).catch(() => 0),
    count(db.collection('signed_contracts').where('paymentMethod', '==', 'card').where('registryPending', '==', true)).catch(() => 0),
  ])).reduce((x, y) => Math.max(x, y), 0);
  // Only real problems with the anchoring account are flagged (a network hiccup or "no keys yet" is not news).
  const chainCode = await checkPlatformAccount().then((c) => c.code).catch(() => 'network');
  const chainAccount = chainCode === 'low_balance' || chainCode === 'not_found' || chainCode === 'mismatch' || chainCode === 'bad_secret' ? chainCode : undefined;
  const comp = await complianceCounts().catch(() => ({ late: 0, soon: 0, openIncidents: 0 }));
  const contractTtl = await contractTtlAlert().catch(() => undefined);
  const openReports = await count(db.collection('listing_reports').where('status', '==', 'open')).catch(() => 0);
  const reconcile = await lastReport().then((r) => (r ? problemsOf(r, Date.now()) : undefined)).catch(() => undefined);
  const input: AttentionInput = {
    reconcile,
    env: { PI_API_KEY: has('PI_API_KEY'), PI_ISSUER_SECRET_KEY: has('PI_ISSUER_SECRET_KEY'), PI_ISSUER_PUBLIC_KEY: has('PI_ISSUER_PUBLIC_KEY'), ADMIN_SESSION_SECRET: has('ADMIN_SESSION_SECRET'), ADMIN_TOTP_SECRET: has('ADMIN_TOTP_SECRET'), ADMIN_PIN_STRONG: has('ADMIN_PIN') ? isStrongPin(process.env.ADMIN_PIN) : undefined, ADMIN_ALERT_EMAIL: (has('GMAIL_USER') && has('GMAIL_APP_PASSWORD')) || has('RESEND_API_KEY') ? has('ADMIN_ALERT_EMAIL') : undefined, CRON_SECRET: has('ADMIN_ALERT_EMAIL') ? has('CRON_SECRET') : undefined },
    usdProperties: props.docs.filter((d) => isUsdPegged(d.data().currency)).length,
    piRateSet: rate !== null,
    openReports,
    incompleteListings: countIncomplete(props.docs.map((d) => d.data())),
    // Pi payouts only: a refund owed in a card currency is a different thing (the admin returns it from the payment company's dashboard).
    pendingPayouts: { count: payouts.docs.filter((d) => !d.data().currency).length, amount: payouts.docs.filter((d) => !d.data().currency).reduce((n, d) => n + (Number(d.data().amount) || 0), 0) },
    cardRefunds: payouts.docs.filter((d) => !!d.data().currency).length,
    latePayouts: latePayoutsOf(payouts.docs.filter((d) => !d.data().currency).map((d) => d.data()), Date.now()),
    cardOrdersToHandOver: cardOrders.docs.filter((d) => !d.data().handedOverAt && !d.data().booking).length,
    kycPending,
    complianceLate: comp.late,
    complianceSoon: comp.soon,
    cardContractsUnanchored,
    chainAccount,
    contractTtl,
    cardOrdersWithoutContract,
    kycOldestHours,
    cardSandboxOn: (process.env.CARD_SANDBOX_SECRET ?? '').length >= 16,
    review: { bookings: rb, holdings: rh, transfers: rt },
    shareMismatches: shareMismatches(
      props.docs.map((d) => ({ id: d.id, title: String(d.data().title ?? d.id).slice(0, 40), sharesSold: Number(d.data().sharesSold) || 0 })),
      confirmed.docs.map((d) => ({ propertyId: String(d.data().propertyId ?? ''), shares: Number(d.data().shares) || 0, status: d.data().status })),
    ).map((p) => p.title),
  };
  return buildAttention(input);
}
