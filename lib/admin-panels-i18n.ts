// Texts of the admin panels in Arabic and English. Pure: no React. Phase 300 moves three panels over:
// the payments list, the payouts and the identity verification. Each panel reads its own dictionary through useLabels().
// A text may hold {name} placeholders; fill() puts the values in. No panel file may choose a language by itself.

import type { AdminLang } from '@/lib/admin-i18n';

export type Bi = { ar: string; en: string };
export type Vars = Record<string, string | number>;

export const fill = (s: string, vars: Vars = {}): string => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
export function pick<D extends Record<string, Bi>>(dict: D, key: keyof D & string, lang: AdminLang, vars?: Vars): string {
  return fill(dict[key][lang], vars);
}

/** Names of the contract types (the same keys as TYPE_LABELS in admin-ui). An unknown type shows as it is. */
export const TYPE_NAMES: Record<string, Bi> = {
  buy: { ar: 'شراء', en: 'Purchase' },
  rent: { ar: 'إيجار', en: 'Rent' },
  hotel: { ar: 'فندق', en: 'Hotel' },
  tokenized: { ar: 'Tokenized', en: 'Tokenized' },
  abroad: { ar: 'خارج البلاد', en: 'Abroad' },
  offplan: { ar: 'أوف بلان', en: 'Off-plan' },
  invest: { ar: 'استثمار', en: 'Investment' },
  resale: { ar: 'إعادة بيع حصص', en: 'Share resale' },
};
export const typeLabel = (type: string, lang: AdminLang): string => TYPE_NAMES[type]?.[lang] ?? type;

export const PAYMENTS = {
  loading: { ar: '...جاري التحميل', en: 'Loading…' },
  count: { ar: 'عدد المدفوعات', en: 'Payments' },
  total: { ar: 'الإجمالي', en: 'Total' },
  average: { ar: 'المتوسط', en: 'Average' },
  title: { ar: 'المدفوعات والعقود الموقّعة', en: 'Payments and signed contracts' },
  export: { ar: '⬇️ تصدير CSV', en: '⬇️ Export CSV' },
  searchPh: { ar: '🔍 عقار / مشتري / رقم عقد / txid', en: '🔍 Property / buyer / contract no. / txid' },
  searchAria: { ar: 'عقار / مشتري / رقم عقد / txid', en: 'Property / buyer / contract no. / txid' },
  typeAria: { ar: 'نوع العملية', en: 'Transaction type' },
  allTypes: { ar: 'كل الأنواع', en: 'All types' },
  none: { ar: 'مفيش مدفوعات مطابقة.', en: 'No matching payments.' },
  openContract: { ar: 'فتح العقد ↗', en: 'Open contract ↗' },
  copyOwner: { ar: '📋 نسخ رابط للمالك', en: '📋 Copy owner link' },
  more: { ar: 'عرض المزيد ({n})', en: 'Show more ({n})' },
} as const satisfies Record<string, Bi>;

export const PAYOUTS = {
  confirmPaid: { ar: 'تأكد إنك حوّلت المبلغ للمستخدم قبل ما تعلّمه مدفوع.', en: 'Make sure you have sent the amount to the user before marking it paid.' },
  notePrompt: { ar: 'رقم عملية التحويل أو ملاحظة (اختياري):', en: 'Transfer reference or a note (optional):' },
  title: { ar: '💸 مستحقات سوق الحصص ({pending} معلّقة · {owed} π)', en: '💸 Share market payouts ({pending} pending · {owed} π)' },
  kindRefund: { ar: 'استرداد', en: 'Refund' },
  kindDistribution: { ar: 'توزيع عوائد', en: 'Income distribution' },
  kindSale: { ar: 'حصيلة بيع', en: 'Sale proceeds' },
  paid: { ar: 'اتحوّل', en: 'Paid' },
  pending: { ar: 'معلّق', en: 'Pending' },
  card: { ar: 'بطاقة: رجّعها من لوحة شركة الدفع', en: 'Card: refund it from the payment provider dashboard' },
  fee: { ar: '· عمولة {fee} π', en: '· fee {fee} π' },
  copy: { ar: '📋 نسخ الاسم والمبلغ', en: '📋 Copy name and amount' },
  markPaid: { ar: '✅ تم التحويل', en: '✅ Sent' },
} as const satisfies Record<string, Bi>;

export const KYC = {
  status_pending: { ar: 'في الانتظار', en: 'Waiting' },
  status_approved: { ar: 'موافق عليه', en: 'Approved' },
  status_rejected: { ar: 'مرفوض', en: 'Rejected' },
  none: { ar: 'مفيش طلبات تحقق لسه.', en: 'No verification requests yet.' },
  title: { ar: '🪪 التحقق من الهوية ({n} في الانتظار)', en: '🪪 Identity verification ({n} waiting)' },
  fourEyes: {
    ar: '"٤ عيون": قرار الهوية بيحتاج توصية من شخص واعتماد من شخص تاني (المالك يقرر مباشرة دايمًا، والمراجع يوصي بس).',
    en: '"Four eyes": an identity decision needs a recommendation from one person and approval from another (the owner can always decide directly; a reviewer only recommends).',
  },
  requireAll: {
    ar: 'إلزام توثيق الهوية لكل المستخدمين قبل الدفع (Pi كمان). حسابات الويب ملزمة دايمًا.',
    en: 'Require identity verification from every user before paying (Pi users too). Web accounts are always required.',
  },
  confirmRequireOn: {
    ar: 'تفعيل إلزام التوثيق لكل المستخدمين (Pi كمان): أي حد مش موثّق مش هيقدر يدفع. متأكد؟',
    en: 'Turn on required verification for every user (Pi too): anyone not verified will not be able to pay. Are you sure?',
  },
  confirmRequireOff: {
    ar: 'إيقاف الإلزام لمستخدمي Pi؟ (حسابات الويب هتفضل ملزمة)',
    en: 'Turn off the requirement for Pi users? (Web accounts stay required)',
  },
  retTitle: { ar: '🗄️ الاحتفاظ ببيانات الهوية', en: '🗄️ Identity data retention' },
  retYears: { ar: 'مدة الاحتفاظ (سنين)', en: 'Retention period (years)' },
  autoDelete: { ar: 'حذف تلقائي يومي', en: 'Daily automatic deletion' },
  due: { ar: 'منتهية المدة دلوقتي: {n}', en: 'Past retention now: {n}' },
  runNow: { ar: '🗑 حذف المنتهي الآن', en: '🗑 Delete expired now' },
  retNote: {
    ar: 'المدة بتتحسب من تاريخ القرار. الحذف التلقائي مقفول افتراضيًا. اللي عليه تجميد قانوني عمره ما بيتحذف.',
    en: 'The period counts from the decision date. Automatic deletion is off by default. Anyone under a legal hold is never deleted.',
  },
  confirmRun: {
    ar: 'حذف نهائي لبيانات {n} شخص عدّت عليهم مدة الاحتفاظ ({years} سنين)؟ مفيش رجوع. اللي عليهم تجميد قانوني مش هيتحذفوا.',
    en: 'Permanently delete the data of {n} people past the retention period ({years} years)? This cannot be undone. People under a legal hold will not be deleted.',
  },
  ranDone: { ar: 'اتنفّذ حذف البيانات المنتهية مدتها.', en: 'Expired data was deleted.' },
  confirmPurge: {
    ar: 'حذف نهائي لبيانات الهوية والصور بتاعة الشخص ده؟ مفيش رجوع (هيحتاج يوثّق من جديد).',
    en: 'Permanently delete this person’s identity data and photos? This cannot be undone (they will have to verify again).',
  },
  purged: { ar: 'اتحذفت بيانات الشخص.', en: 'The person’s data was deleted.' },
  holdOn: { ar: 'اتفعّل التجميد القانوني: البيانات مش هتتحذف.', en: 'Legal hold is on: the data will not be deleted.' },
  holdOff: { ar: 'اتشال التجميد القانوني.', en: 'Legal hold removed.' },
  failed: { ar: 'تعذّر التنفيذ: {msg}', en: 'Could not do it: {msg}' },
  rejectPrompt: { ar: 'سبب الرفض (هيظهر للمستخدم):', en: 'Reason for rejection (the user will see it):' },
  confirmApprove: {
    ar: 'وافق بس بعد ما تراجع الاسم والدولة وتفحص قوائم العقوبات (AML). متأكد؟',
    en: 'Approve only after you have checked the name and country and screened the sanctions lists (AML). Are you sure?',
  },
  proposed: { ar: '🟡 اتسجّلت توصيتك. القرار النهائي لازم يعتمده شخص تاني.', en: '🟡 Your recommendation was recorded. Someone else must approve the final decision.' },
  mailedYes: { ar: '✉️ اتبعت إيميل بالقرار للمستخدم.', en: '✉️ An email with the decision was sent to the user.' },
  mailedNo: {
    ar: 'القرار اتسجّل. مفيش إيميل اتبعت (إيميل المستخدم مش متأكد أو الإيميل مش متضبط).',
    en: 'The decision was recorded. No email was sent (the user’s email is not verified or email is not set up).',
  },
  legalHold: { ar: '🔒 تجميد قانوني', en: '🔒 Legal hold' },
  consent: { ar: '✔ موافقة {date}', en: '✔ Consent {date}' },
  docPassport: { ar: 'جواز سفر', en: 'Passport' },
  docId: { ar: 'بطاقة هوية', en: 'ID card' },
  openFiles: { ar: '{doc}: افتح كل صورة وقارنها بالاسم وبالسيلفي', en: '{doc}: open each photo and compare it with the name and the selfie' },
  fileFront: { ar: 'الوش', en: 'Front' },
  fileBack: { ar: 'الضهر', en: 'Back' },
  fileSelfie: { ar: 'سيلفي', en: 'Selfie' },
  proposalApprove: { ar: 'قبول', en: 'Approve' },
  proposalReject: { ar: 'رفض', en: 'Reject' },
  proposalLine: { ar: '🟡 توصية من {name}: {decision}{reason}. في انتظار اعتماد شخص تاني.', en: '🟡 Recommendation from {name}: {decision}{reason}. Waiting for someone else to approve.' },
  unhold: { ar: '🔓 شيل التجميد', en: '🔓 Remove hold' },
  purge: { ar: '🗑 حذف بياناته', en: '🗑 Delete their data' },
  approve: { ar: '✅ موافقة', en: '✅ Approve' },
  reject: { ar: '❌ رفض', en: '❌ Reject' },
  revoke: { ar: '⛔ سحب الموافقة', en: '⛔ Revoke approval' },
} as const satisfies Record<string, Bi>;
