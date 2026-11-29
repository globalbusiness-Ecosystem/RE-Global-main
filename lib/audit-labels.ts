// Labels and one-line summaries for the admin activity log, in Arabic (the default) and English (pure, no server imports).

import type { AdminLang } from '@/lib/admin-i18n';

export const AUDIT_LABELS: Record<string, string> = {
  'property.create': 'إضافة عقار', 'property.edit': 'تعديل عقار', 'property.toggle': 'تغيير حالة عقار', 'property.delete': 'حذف عقار',
  'user.ban': 'حظر مستخدم', 'user.unban': 'إلغاء حظر مستخدم',
  'rewards.rules': 'تعديل برنامج المكافآت', 'booking.cancel': 'إلغاء حجز', 'booking.block': 'إغلاق أيام على عقار', 'booking.unblock': 'فتح أيام كانت مغلقة', 'booking.policy': 'تعديل سياسة الإلغاء', 'notify.test': 'إرسال إيميل تجريبي', 'review.reply': 'رد على تقييم ضيف', 'review.reply.clear': 'حذف رد على تقييم', 'review.hide': 'إخفاء تقييم ضيف', 'review.show': 'إظهار تقييم ضيف', 'shares.cancel': 'إلغاء حصص مستثمر', 'market.listing.cancel': 'إلغاء عرض في سوق الحصص',
  'market.fee': 'تعديل عمولة إعادة البيع', 'pricing.rate': 'تعديل سعر Pi/USD', 'payout.paid': 'تعليم مستحق كمدفوع',
  'content.create': 'إضافة محتوى', 'content.update': 'تعديل محتوى', 'content.delete': 'حذف محتوى', 'content.toggle': 'تفعيل/إيقاف محتوى',
  'admin.login': 'تسجيل دخول الأدمن', 'admin.revoke': 'خروج من كل جلسات الأدمن', 'admin.backup': 'تصدير نسخة احتياطية',
  'listing.report.resolve': 'قفل بلاغ على عقار', 'legal.save': 'حفظ إعدادات قانونية', 'contract.terms': 'تعديل بنود العقد', 'property.owner': 'تعديل مالك عقار', 'distribution.save': 'حفظ مسودة توزيع عوائد', 'distribution.cancel': 'إلغاء مسودة توزيع عوائد', 'distribution.approve': 'اعتماد توزيع عوائد وإنشاء مستحقات', 'texts.save': 'حفظ نصوص الموقع', 'display.demo': 'إظهار/إخفاء العقارات التجريبية', 'display.tours': 'إظهار/إخفاء الجولات 360',
};

export const AUDIT_LABELS_EN: Record<string, string> = {
  'property.create': 'Property added', 'property.edit': 'Property edited', 'property.toggle': 'Property status changed', 'property.delete': 'Property deleted',
  'user.ban': 'User banned', 'user.unban': 'User unbanned',
  'rewards.rules': 'Rewards program edited', 'booking.cancel': 'Booking cancelled', 'booking.block': 'Dates closed on a property', 'booking.unblock': 'Closed dates reopened', 'booking.policy': 'Cancellation policy edited', 'notify.test': 'Test e-mail sent', 'review.reply': 'Replied to a guest review', 'review.reply.clear': 'Review reply deleted', 'review.hide': 'Guest review hidden', 'review.show': 'Guest review shown', 'shares.cancel': 'Investor shares cancelled', 'market.listing.cancel': 'Shares market listing cancelled',
  'market.fee': 'Resale fee edited', 'pricing.rate': 'Pi/USD rate edited', 'payout.paid': 'Payout marked as paid',
  'content.create': 'Content added', 'content.update': 'Content edited', 'content.delete': 'Content deleted', 'content.toggle': 'Content switched on/off',
  'admin.login': 'Admin sign-in', 'admin.revoke': 'Signed out of all admin sessions', 'admin.backup': 'Backup exported',
  'listing.report.resolve': 'Property report closed', 'legal.save': 'Legal settings saved', 'contract.terms': 'Contract terms edited', 'property.owner': 'Property owner edited', 'distribution.save': 'Yield distribution draft saved', 'distribution.cancel': 'Yield distribution draft cancelled', 'distribution.approve': 'Yield distribution approved and payouts created', 'texts.save': 'Site texts saved', 'display.demo': 'Demo properties shown/hidden', 'display.tours': '360 tours shown/hidden',
};

export function auditLabel(action: string, lang: AdminLang = 'ar'): string {
  return (lang === 'en' ? AUDIT_LABELS_EN : AUDIT_LABELS)[action] ?? action;
}

// The few words inside the summaries.
const W = {
  shariahOn: { ar: 'بند الشريعة: مفعّل', en: 'Shariah clause: on' },
  shariahOff: { ar: 'بند الشريعة: متوقف', en: 'Shariah clause: off' },
  refund: { ar: 'استرداد {v} π', en: 'Refund {v} π' },
  shares: { ar: '{v} حصة', en: '{v} shares' },
  hide: { ar: 'إخفاء', en: 'Hide' },
  show: { ar: 'إظهار', en: 'Show' },
  paidHeld: { ar: '{a} مستحق · {b} محجوز', en: '{a} payouts · {b} held' },
  revision: { ar: 'نسخة {v}', en: 'Version {v}' },
} as const;
const w = (k: keyof typeof W, lang: AdminLang, v = '', b = '') => W[k][lang].replace('{v}', () => v).replace('{a}', () => v).replace('{b}', () => b);

const s = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 80) : '');

// A short, safe summary of what the action touched (only known fields, never the whole detail object).
export function auditSummary(action: string, detail: Record<string, unknown> | null | undefined, lang: AdminLang = 'ar'): string {
  const d = detail ?? {};
  switch (action) {
    case 'property.edit': return [s(d.title), d.shariah === true ? w('shariahOn', lang) : d.shariah === false ? w('shariahOff', lang) : ''].filter(Boolean).join(' · ');
    case 'booking.cancel': return [s(d.title), d.guest ? `@${s(d.guest)}` : '', d.refund != null ? w('refund', lang, s(d.refund)) : ''].filter(Boolean).join(' · ');
    case 'booking.block': case 'booking.unblock': return [s(d.title), d.start && d.end ? `${s(d.start)} → ${s(d.end)}` : '', s(d.note)].filter(Boolean).join(' · ');
    case 'review.hide': case 'review.show': case 'review.reply': case 'review.reply.clear': return s(d.title);
    case 'rewards.rules': return `${s(d.from)} ← ${s(d.to)}`;
    case 'booking.policy': return `${s(d.from)} ← ${s(d.to)}`;
    case 'shares.cancel': return [s(d.title), d.buyer ? `@${s(d.buyer)}` : '', d.shares != null ? w('shares', lang, s(d.shares)) : '', d.refund != null ? w('refund', lang, s(d.refund)) : ''].filter(Boolean).join(' · ');
    case 'market.listing.cancel': return [s(d.title), d.seller ? `@${s(d.seller)}` : ''].filter(Boolean).join(' · ');
    case 'display.demo': return d.to === false ? w('hide', lang) : w('show', lang);
    case 'display.tours': return d.to === false ? w('hide', lang) : w('show', lang);
    case 'market.fee': return `${s(d.from)}% ← ${s(d.to)}%`;
    case 'pricing.rate': return `${s(d.from)} ← ${s(d.to)}`;
    case 'payout.paid': return [s(d.id), s(d.note)].filter(Boolean).join(' · ');
    case 'user.ban': case 'user.unban': return [d.username ? `@${s(d.username)}` : '', s(d.reason)].filter(Boolean).join(' · ');
    case 'legal.save': return s(d.country);
    case 'distribution.approve': return w('paidHeld', lang, s(d.paid), s(d.held));
    case 'contract.terms': return `${w('revision', lang, s(d.revision))}${d.note ? ' · ' + s(d.note) : ''}`;
    case 'texts.save': return [s(d.page), s(d.lang)].filter(Boolean).join(' · ');
    default: return s(d.title) || s(d.username) || s(d.id) || s(d.kind);
  }
}
