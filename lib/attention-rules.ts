// What the admin should look at right now. Pure: takes plain counts and yes/no flags (never secret values).

const CHAIN_ACCOUNT_TEXT = {
  low_balance: 'رصيد حساب المنصة على Pi Testnet قليل: لو خلص، عقود البطاقة مش هتتثبّت على البلوك تشين. شحنه بـ Test-π (الهوية والامتثال ← طلبات البطاقة ← 🔍 افحص حساب المنصة بيعرض عنوانه).',
  not_found: 'حساب تثبيت العقود مش موجود على Pi Testnet (لازم يتفعّل ويتشحن): الهوية والامتثال ← طلبات البطاقة ← 🔍 افحص حساب المنصة.',
  mismatch: 'المفتاح العام في Vercel (PI_ISSUER_PUBLIC_KEY) مش بتاع المفتاح السري: شيله أو صحّحه.',
  bad_secret: 'مفتاح تثبيت العقود السري (CHAIN_ANCHOR_SECRET_KEY أو PI_ISSUER_SECRET_KEY) شكله مش سليم.',
} as const;

export type AttentionInput = {
  env: { PI_API_KEY: boolean; PI_ISSUER_SECRET_KEY: boolean; PI_ISSUER_PUBLIC_KEY: boolean; ADMIN_SESSION_SECRET: boolean; ADMIN_TOTP_SECRET?: boolean; ADMIN_PIN_STRONG?: boolean; ADMIN_ALERT_EMAIL?: boolean; CRON_SECRET?: boolean };
  usdProperties: number;
  piRateSet: boolean;
  pendingPayouts: { count: number; amount: number };
  review: { bookings: number; holdings: number; transfers: number };
  /** Titles of properties whose sold-shares counter does not match the confirmed purchases. */
  shareMismatches?: string[];
  /** Reports about listings that nobody has looked at yet. */
  openReports?: number;
  /** Visible listings with no photo, no price or no map spot. */
  incompleteListings?: number;
  /** Card payments: sales paid and waiting to be handed over, refunds owed in a card currency, identity requests waiting. */
  cardOrdersToHandOver?: number;
  cardRefunds?: number;
  /** Card contracts that are signed but whose fingerprint is not on the blockchain yet. */
  cardContractsUnanchored?: number;
  /** What the check of the platform's blockchain account found (only the problems; 'ok', 'network' and 'no_keys' are not passed). */
  chainAccount?: 'low_balance' | 'not_found' | 'mismatch' | 'bad_secret';
  /** Active smart contracts whose storage has under 30 days left (count, and the lowest number of days). Only problems are passed. */
  contractTtl?: { count: number; minDays: number };
  /** Paid card orders of web buyers that have no signed contract (the buyer sees nothing in Contracts). */
  cardOrdersWithoutContract?: number;
  kycPending?: number;
  /** What the last comparison with the network found (see lib/reconciliation): deals that differ, and sent transactions with no answer or a late failure. */
  reconcile?: { deals: number; dealsBad: number; stale: number; failed: number };
  /** Compliance register: incidents or privacy requests past their deadline / within a day or so of it, and incidents nobody has started on. */
  complianceLate?: number;
  complianceSoon?: number;
  /** Hours the oldest identity request has been waiting (people are blocked from paying until it is decided). */
  kycOldestHours?: number;
  /** The test payment provider is switched on (CARD_SANDBOX_SECRET is set). */
  cardSandboxOn?: boolean;
  /** Pi payouts (refunds, resale proceeds) that have waited for the admin longer than LATE_PAYOUT_HOURS: money people are owed. */
  latePayouts?: { count: number; amount: number };
};

/** `text` is the Arabic sentence (it goes into e-mails too). `vars` are the numbers inside it, so a screen can say the same thing in another language. */
export type AttentionItem = { id: string; level: 'bad' | 'warn'; text: string; tab: 'dashboard' | 'properties' | 'payments' | 'trust' | 'users' | 'content' | 'escrow'; vars?: Record<string, string | number> };

/** A pending payout older than this counts as late (it is somebody's money). */
export const LATE_PAYOUT_HOURS = 72;

/** A person waiting this long to be verified counts as late. */
const KYC_LATE_HOURS = 48;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Of the pending Pi payouts, those that have waited LATE_PAYOUT_HOURS or more. A payout with no known creation time is not counted. */
export function latePayoutsOf(rows: { amount?: unknown; createdAt?: { toMillis?: () => number } | null }[], nowMs: number): { count: number; amount: number } {
  const late = rows.filter((r) => { const t = r.createdAt?.toMillis?.(); return typeof t === 'number' && nowMs - t >= LATE_PAYOUT_HOURS * 3_600_000; });
  return { count: late.length, amount: late.reduce((n, r) => n + (Number(r.amount) || 0), 0) };
}

// Items that stop money or contracts come first ("bad"), then things waiting on a person ("warn").
export function buildAttention(i: AttentionInput): AttentionItem[] {
  const out: AttentionItem[] = [];
  if (i.cardSandboxOn) out.push({ id: 'card-sandbox', level: 'bad', text: 'محاكي الدفع بالبطاقة شغال (CARD_SANDBOX_SECRET): أي مستخدم مسجّل يقدر يعلّم عقار "مباع" أو حجز "مؤكد" من غير ما يدفع. شيله من Vercel وأعد النشر قبل ما تفتح الموقع للناس.', tab: 'dashboard' });
  if (!i.env.PI_API_KEY) out.push({ id: 'env-pi-key', level: 'bad', text: 'مفتاح Pi API مش متضبط في Vercel: الدفع واقف.', tab: 'dashboard' });
  if (!i.env.PI_ISSUER_SECRET_KEY || !i.env.PI_ISSUER_PUBLIC_KEY) out.push({ id: 'env-signing', level: 'bad', text: 'مفاتيح توقيع العقود ناقصة في Vercel: العمليات مش هتتسجل ولا هيتعملها عقد.', tab: 'dashboard' });
  if (!i.env.ADMIN_SESSION_SECRET) out.push({ id: 'env-admin-secret', level: 'bad', text: 'ADMIN_SESSION_SECRET مش متضبط: جلسة الأدمن مش آمنة.', tab: 'dashboard' });
  if (i.usdProperties > 0 && !i.piRateSet) out.push({ id: 'rate', level: 'bad', text: `في ${i.usdProperties} عقار مسعّر بالدولار وسعر Pi مش متحدد: محدش يقدر يشتريهم. حدده من المحتوى ← 💱.`, vars: { n: i.usdProperties }, tab: 'content' });
  const r = i.review;
  if (r.bookings > 0) out.push({ id: 'review-bookings', level: 'bad', text: `${r.bookings} حجز محتاج مراجعة (الضيف دفع والأيام اتاخدت): الغيه عشان يتعمله استرداد.`, vars: { n: r.bookings }, tab: 'payments' });
  if (r.holdings > 0) out.push({ id: 'review-holdings', level: 'bad', text: `${r.holdings} شراء حصص محتاج مراجعة (المشتري دفع والحصص خلصت): الغيه عشان يتعمله استرداد.`, vars: { n: r.holdings }, tab: 'payments' });
  if (r.transfers > 0) out.push({ id: 'review-transfers', level: 'bad', text: `${r.transfers} عملية في سوق الحصص محتاجة مراجعة: ليها استرداد معلّق.`, vars: { n: r.transfers }, tab: 'payments' });
  if ((i.latePayouts?.count ?? 0) > 0) out.push({ id: 'payouts-late', level: 'bad', text: `${i.latePayouts?.count} مستحقات متأخرة أكتر من ${LATE_PAYOUT_HOURS / 24} أيام (${round2(i.latePayouts?.amount ?? 0)} π): دي فلوس ناس مستنية، حوّلها النهارده: المدفوعات ← التحويلات والاستردادات.`, vars: { n: i.latePayouts?.count ?? 0, amount: round2(i.latePayouts?.amount ?? 0), d: LATE_PAYOUT_HOURS / 24 }, tab: 'payments' });
  if (i.pendingPayouts.count > 0) out.push({ id: 'payouts', level: 'warn', text: `${i.pendingPayouts.count} مستحقات معلّقة (${round2(i.pendingPayouts.amount)} π) محتاجة تحويل منك.`, vars: { n: i.pendingPayouts.count, amount: round2(i.pendingPayouts.amount) }, tab: 'payments' });
  if ((i.cardOrdersToHandOver ?? 0) > 0) out.push({ id: 'card-handover', level: 'warn', text: `${i.cardOrdersToHandOver} طلب اتدفع ببطاقة ومستني تسليم العقار للمشتري: الهوية والامتثال ← طلبات البطاقة.`, vars: { n: i.cardOrdersToHandOver ?? 0 }, tab: 'trust' });
  if ((i.cardRefunds ?? 0) > 0) out.push({ id: 'card-refunds', level: 'warn', text: `${i.cardRefunds} استرداد بالبطاقة محتاج ترجّعه من لوحة شركة الدفع (مش بـ Pi): المدفوعات ← التحويلات والاستردادات.`, vars: { n: i.cardRefunds ?? 0 }, tab: 'payments' });
  if ((i.cardOrdersWithoutContract ?? 0) > 0) out.push({ id: 'card-no-contract', level: 'bad', text: `${i.cardOrdersWithoutContract} طلب بطاقة مدفوع من غير عقد (المشتري مش شايف حاجة في "العقود"): الهوية والامتثال ← طلبات البطاقة ← زرار "ثبّت العقود". لو فشل راجع مفاتيح PI_ISSUER_* في Vercel.`, vars: { n: i.cardOrdersWithoutContract ?? 0 }, tab: 'trust' });
  if (i.chainAccount) out.push({ id: 'chain-account', level: i.chainAccount === 'low_balance' ? 'warn' : 'bad', text: CHAIN_ACCOUNT_TEXT[i.chainAccount], vars: { kind: i.chainAccount }, tab: 'payments' });
  if (i.contractTtl) out.push({ id: 'contract-ttl', level: i.contractTtl.minDays < 7 ? 'bad' : 'warn', text: `${i.contractTtl.count} عقد ذكي مفعّل عمر تخزينه قرّب يخلص (الأقل ${i.contractTtl.minDays} يوم): الأدمن ← العقود ← لوحة TTL ← زرار "مدّد من هنا بمحفظتك". لو خلص، العقد بيتأرشف.`, vars: { n: i.contractTtl.count, d: i.contractTtl.minDays }, tab: 'trust' });
  if ((i.cardContractsUnanchored ?? 0) > 0) out.push({ id: 'card-contracts', level: 'warn', text: `${i.cardContractsUnanchored} عقد دفع بالبطاقة اتوقّع بس لسه مش متثبّت على البلوك تشين: الهوية والامتثال ← طلبات البطاقة ← زرار "ثبّت العقود".`, vars: { n: i.cardContractsUnanchored ?? 0 }, tab: 'trust' });
  if ((i.kycPending ?? 0) > 0) {
    const h = Math.floor(i.kycOldestHours ?? 0);
    const late = h >= KYC_LATE_HOURS;
    out.push({ id: 'kyc-pending', level: late ? 'bad' : 'warn', text: `${i.kycPending} طلب تحقق هوية مستني مراجعتك${h >= 1 ? ` (أقدم واحد مستني من ${h >= 48 ? `${Math.floor(h / 24)} يوم` : `${h} ساعة`})` : ''}، ومستخدمو الويب مش هيقدروا يدفعوا قبل الموافقة${late ? ': اتأخر، راجعه النهاردة' : ''}: الهوية والامتثال ← التحقق من الهوية.`, vars: { n: i.kycPending ?? 0, h, late: late ? 1 : 0 }, tab: 'trust' });
  }
  if ((i.complianceLate ?? 0) > 0) out.push({ id: 'compliance-late', level: 'bad', text: `${i.complianceLate} بند في سجل الامتثال عدّى موعده (إخطار حادثة أمنية أو رد على طلب بيانات): الهوية والامتثال ← سجل الامتثال.`, vars: { n: i.complianceLate ?? 0 }, tab: 'trust' });
  else if ((i.complianceSoon ?? 0) > 0) out.push({ id: 'compliance-soon', level: 'warn', text: `${i.complianceSoon} بند في سجل الامتثال موعده قرّب: الهوية والامتثال ← سجل الامتثال.`, vars: { n: i.complianceSoon ?? 0 }, tab: 'trust' });
  const rec = i.reconcile;
  if (rec && rec.deals > 0) out.push({ id: 'reconcile-deals', level: rec.dealsBad > 0 ? 'bad' : 'warn', text: `${rec.deals} صفقة على الشبكة مختلفة عن سجلات المنصة أو محتاجة تصرف: الضمان ← تسوية الصفقات.`, vars: { n: rec.deals }, tab: 'escrow' });
  if (rec && rec.stale + rec.failed > 0) out.push({ id: 'reconcile-tx', level: 'warn', text: `معاملات مرسلة محتاجة نظرة: ${rec.stale} من غير رد من الشبكة و${rec.failed} فشلت: الضمان ← تسوية الصفقات.`, vars: { stale: rec.stale, failed: rec.failed }, tab: 'escrow' });
  const m = i.shareMismatches ?? [];
  if (m.length > 0) out.push({ id: 'share-mismatch', level: 'warn', text: `${m.length} عقار عدّاد الحصص المباعة فيه مش مطابق لمشتريات المستثمرين (${m.slice(0, 3).join('، ')}${m.length > 3 ? '...' : ''}): راجعهم قبل ما تعدّل في الحصص.`, vars: { n: m.length, titles: m.slice(0, 3).join(', ') + (m.length > 3 ? '...' : '') }, tab: 'payments' });
  if ((i.openReports ?? 0) > 0) out.push({ id: 'reports', level: 'warn', text: `${i.openReports} بلاغ على عقارات مستني مراجعتك (من صفحة العقار العامة): افتح لوحة التحكم ← بلاغات العقارات.`, vars: { n: i.openReports ?? 0 }, tab: 'dashboard' });
  if ((i.incompleteListings ?? 0) > 0) out.push({ id: 'incomplete-listings', level: 'warn', text: `${i.incompleteListings} عقار ظاهر للزوار ناقصه صورة أو سعر أو موقع خريطة (زرار 📍 معطّل عندهم): افتح العقارات ← ناقصة البيانات.`, vars: { n: i.incompleteListings ?? 0 }, tab: 'properties' });
  if (i.env.ADMIN_TOTP_SECRET === false) out.push({ id: 'env-2fa', level: 'warn', text: 'دخول الأدمن بالـ PIN بس: فعّل التحقق بخطوتين (ADMIN_TOTP_SECRET). الخطوات في دليل التشغيل.', tab: 'dashboard' });
  if (i.env.ADMIN_PIN_STRONG === false) out.push({ id: 'env-pin', level: 'warn', text: 'الـ PIN بتاع الأدمن ضعيف (قصير أو أرقام بسيطة): غيّره في Vercel (ADMIN_PIN) لـ 10 حروف/أرقام أو أكتر، أو 8 فيها حروف وأرقام.', tab: 'dashboard' });
  if (i.env.ADMIN_ALERT_EMAIL === false) out.push({ id: 'env-alert', level: 'warn', text: 'مفيش إيميل تنبيهات أمنية: ضيف ADMIN_ALERT_EMAIL في Vercel عشان توصلك رسالة عند أي دخول جديد للأدمن.', tab: 'dashboard' });
  if (i.env.CRON_SECRET === false) out.push({ id: 'env-cron', level: 'warn', text: 'الملخص اليومي على الإيميل مش شغال: ضيف CRON_SECRET (نص عشوائي طويل) في Vercel.', tab: 'dashboard' });
  return out;
}
