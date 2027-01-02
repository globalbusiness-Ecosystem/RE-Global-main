// Labels and one-line summaries for the admin activity log, in Arabic (the default) and English (pure, no server imports).

import type { AdminLang } from '@/lib/admin-i18n';
import { pathLabel } from '@/lib/audit-paths';

export const AUDIT_LABELS: Record<string, string> = {
  'payment.recover': 'استرجاع دفعة غير مسجلة', 'property.create': 'إضافة عقار', 'property.edit': 'تعديل عقار', 'property.toggle': 'تغيير حالة عقار', 'property.move': 'نقل عقار لقسم آخر', 'property.delete': 'حذف عقار',
  'user.ban': 'حظر مستخدم', 'user.unban': 'إلغاء حظر مستخدم',
  'rewards.rules': 'تعديل برنامج المكافآت', 'booking.cancel': 'إلغاء حجز', 'booking.block': 'إغلاق أيام على عقار', 'booking.unblock': 'فتح أيام كانت مغلقة', 'booking.policy': 'تعديل سياسة الإلغاء', 'notify.test': 'إرسال إيميل تجريبي', 'review.reply': 'رد على تقييم ضيف', 'review.reply.clear': 'حذف رد على تقييم', 'review.hide': 'إخفاء تقييم ضيف', 'review.show': 'إظهار تقييم ضيف', 'shares.cancel': 'إلغاء حصص مستثمر', 'market.listing.cancel': 'إلغاء عرض في سوق الحصص',
  'market.fee': 'تعديل عمولة إعادة البيع', 'pricing.rate': 'تعديل سعر Pi/USD', 'payout.paid': 'تعليم مستحق كمدفوع',
  'content.create': 'إضافة محتوى', 'content.update': 'تعديل محتوى', 'content.delete': 'حذف محتوى', 'content.toggle': 'تفعيل/إيقاف محتوى',
  'admin.login': 'تسجيل دخول الأدمن', 'admin.revoke': 'خروج من كل جلسات الأدمن', 'admin.backup': 'تصدير نسخة احتياطية',
  'listing.report.resolve': 'قفل بلاغ على عقار', 'legal.save': 'حفظ إعدادات قانونية', 'contract.terms': 'تعديل بنود العقد', 'property.owner': 'تعديل مالك عقار', 'distribution.save': 'حفظ مسودة توزيع عوائد', 'distribution.cancel': 'إلغاء مسودة توزيع عوائد', 'distribution.approve': 'اعتماد توزيع عوائد وإنشاء مستحقات', 'texts.save': 'حفظ نصوص الموقع', 'display.demo': 'إظهار/إخفاء العقارات التجريبية', 'display.tours': 'إظهار/إخفاء الجولات 360',
};

export const AUDIT_LABELS_EN: Record<string, string> = {
  'payment.recover': 'Unrecorded payment checked', 'property.create': 'Property added', 'property.edit': 'Property edited', 'property.toggle': 'Property status changed', 'property.move': 'Property moved to another section', 'property.delete': 'Property deleted',
  'user.ban': 'User banned', 'user.unban': 'User unbanned',
  'rewards.rules': 'Rewards program edited', 'booking.cancel': 'Booking cancelled', 'booking.block': 'Dates closed on a property', 'booking.unblock': 'Closed dates reopened', 'booking.policy': 'Cancellation policy edited', 'notify.test': 'Test e-mail sent', 'review.reply': 'Replied to a guest review', 'review.reply.clear': 'Review reply deleted', 'review.hide': 'Guest review hidden', 'review.show': 'Guest review shown', 'shares.cancel': 'Investor shares cancelled', 'market.listing.cancel': 'Shares market listing cancelled',
  'market.fee': 'Resale fee edited', 'pricing.rate': 'Pi/USD rate edited', 'payout.paid': 'Payout marked as paid',
  'content.create': 'Content added', 'content.update': 'Content edited', 'content.delete': 'Content deleted', 'content.toggle': 'Content switched on/off',
  'admin.login': 'Admin sign-in', 'admin.revoke': 'Signed out of all admin sessions', 'admin.backup': 'Backup exported',
  'listing.report.resolve': 'Property report closed', 'legal.save': 'Legal settings saved', 'contract.terms': 'Contract terms edited', 'property.owner': 'Property owner edited', 'distribution.save': 'Yield distribution draft saved', 'distribution.cancel': 'Yield distribution draft cancelled', 'distribution.approve': 'Yield distribution approved and payouts created', 'texts.save': 'Site texts saved', 'display.demo': 'Demo properties shown/hidden', 'display.tours': '360 tours shown/hidden',
};

// The rest of the actions the server records (so no row in the log shows a raw code). [code, Arabic, English]
const EXTRA: [string, string, string][] = [
  ['admin.write', 'عملية تعديل (بواسطة مين)', 'A change was made (and by whom)'],
  ['admin.login.badcode', 'محاولة دخول بكود غلط', 'Sign-in attempt with a wrong code'],
  ['admin.login.suspended', 'محاولة دخول من حساب موقوف', 'Sign-in attempt from a suspended account'],
  ['admin.account.create', 'إنشاء حساب موظف', 'Staff account created'],
  ['admin.account.delete', 'حذف حساب موظف', 'Staff account deleted'],
  ['admin.account.role', 'تغيير صلاحية موظف', 'Staff role changed'],
  ['admin.passkey.add', 'إضافة مفتاح دخول (Passkey)', 'Passkey added'],
  ['admin.passkey.remove', 'حذف مفتاح دخول (Passkey)', 'Passkey removed'],
  ['admin.staffTotp.policy', 'تغيير إلزام التحقق بخطوتين للموظفين', 'Staff two-step requirement changed'],
  ['admin.totp.begin', 'بدء تفعيل التحقق بخطوتين', 'Two-step setup started'],
  ['admin.totp.enabled', 'تفعيل التحقق بخطوتين', 'Two-step verification turned on'],
  ['user.passkeys.reset', 'مسح مفاتيح الدخول لمستخدم', 'A user\'s passkeys reset'],
  ['about.update', 'تعديل صفحة نبذة عنا', 'About page edited'],
  ['announcements.update', 'تعديل الإعلانات والفيديو', 'Announcements and video edited'],
  ['appIcon.update', 'تغيير أيقونة التطبيق', 'App icon changed'],
  ['badges.thresholds', 'تعديل حدود الشارات', 'Badge thresholds edited'],
  ['badge.override', 'تحديد شارة عضو يدوياً', 'A member\'s badge set by hand'],
  ['badge.override.clear', 'إرجاع شارة عضو للتلقائي', 'A member\'s badge returned to automatic'],
  ['branding.update', 'تغيير اللوجو', 'Logo changed'],
  ['celebration.update', 'تعديل رسالة الاحتفال', 'Celebration message edited'],
  ['founder.update', 'تعديل بيانات المؤسس', 'Founder details edited'],
  ['founder.link', 'تعديل رابط المؤسس', 'Founder link edited'],
  ['homeFeatures.update', 'تعديل شريط الرئيسية', 'Home strip edited'],
  ['lockimage.update', 'تغيير صورة شاشة القفل', 'Lock-screen image changed'],
  ['card-order.handed-over', 'تسليم عقار لطلب بطاقة', 'Property handed over for a card order'],
  ['compliance.incident.create', 'تسجيل حادث في سجل الامتثال', 'Incident logged in the compliance register'],
  ['compliance.request.create', 'تسجيل طلب في سجل الامتثال', 'Request logged in the compliance register'],
  ['contracts.anchor', 'تثبيت عقد على الشبكة', 'Contract anchored on the network'],
  ['dealbinding.bind', 'ربط صفقة بعقار', 'Deal linked to a property'],
  ['contractrecord.save', 'حفظ لقطة لبيانات عقد', 'Contract record saved'],
  ['ttl.extend', 'تمديد صلاحية تخزين عقد من محفظة', 'Contract storage lifetime extended from a wallet'],
  ['trustline.send', 'إرسال طلب trustline من محفظة', 'Trustline request sent from a wallet'],
  ['txsubmit.send', 'إرسال معاملة موقّعة للشبكة', 'Signed transaction sent'],
  ['reconciliation.run', 'تشغيل المطابقة مع الشبكة', 'Comparison with the network run'],
  ['deployedcontracts.add', 'تسجيل عقد جديد', 'Contract registered'],
  ['deployedcontracts.arbiters', 'تحديث محكّمي عقد', 'Contract arbiters updated'],
  ['deployedcontracts.hash', 'تحديث بصمة عقد', 'Contract hash updated'],
  ['deployedcontracts.status', 'تغيير حالة عقد', 'Contract status changed'],
  ['deployedcontracts.visibility', 'إظهار أو إخفاء عقد عن المستخدمين', 'Contract shown or hidden for users'],
  ['drill.add', 'تسجيل تجربة إيقاف طارئ', 'Emergency-stop drill recorded'],
  ['escrowconfig.contract', 'تغيير عقد الضمان', 'Escrow contract changed'],
  ['escrowconfig.mode', 'تغيير وضع الضمان', 'Escrow mode changed'],
  ['escrowconfig.save', 'حفظ إعدادات الضمان', 'Escrow settings saved'],
  ['kyc.approved', 'اعتماد توثيق هوية', 'Identity approved'],
  ['kyc.rejected', 'رفض توثيق هوية', 'Identity rejected'],
  ['kyc.fourEyes', 'تغيير قاعدة الموافقة بشخصين', 'Two-person approval rule changed'],
  ['kyc.hold', 'تجميد بيانات هوية', 'Identity data put on hold'],
  ['kyc.policy', 'تغيير سياسة التوثيق', 'Verification policy changed'],
  ['kyc.proposed', 'اقتراح قرار على هوية', 'Identity decision proposed'],
  ['kyc.purge', 'حذف بيانات هوية', 'Identity data deleted'],
  ['kyc.retention.policy', 'تغيير مدة الاحتفاظ ببيانات الهوية', 'Identity retention period changed'],
  ['kyc.vault.encrypt', 'تشفير خزنة الهوية', 'Identity vault encrypted'],
  ['kyc.view-file', 'فتح ملف هوية', 'Identity file opened'],
  ['kyc.watchlist', 'فحص قوائم العقوبات', 'Sanctions-list check'],
  ['moneyplan.save', 'حفظ الخطة المالية', 'Money plan saved'],
  ['partner.referral.link', 'ربط إحالة شريك', 'Partner referral linked'],
  ['partners.program', 'تعديل برنامج الشركاء', 'Partners program edited'],
  ['platformmode.set', 'تغيير وضع المنصة', 'Platform mode changed'],
  ['propertypath.link', 'ربط عقار بعقد', 'Property linked to a contract'],
  ['securitylab.audit', 'تشغيل فحص معمل الأمان', 'Security lab check run'],
  ['securitylab.report', 'استلام تقرير معمل الأمان', 'Security lab report received'],
  ['walletblock.add', 'حظر محفظة', 'Wallet blocked'],
  ['walletblock.remove', 'فك حظر محفظة', 'Wallet unblocked'],
  ['project.create', 'إنشاء مشروع وحدات', 'Unit project created'],
  ['project.edit', 'تعديل مشروع وحدات', 'Unit project edited'],
  ['project.publish', 'نشر مشروع وحدات', 'Unit project published'],
  ['project.unpublish', 'إخفاء مشروع وحدات', 'Unit project hidden'],
  ['project.import', 'استيراد وحدات', 'Units imported'],
  ['project.sync', 'تحديث بيانات وحدات المشروع', 'Project units updated'],
  ['projectcontract.send', 'إرسال معاملة عقد المشروع للشبكة', 'Project contract transaction sent'],
  ['projectcontract.unlink', 'فك ربط عقد المشروع', 'Project contract unlinked'],
];
for (const [k, ar, en] of EXTRA) { AUDIT_LABELS[k] ??= ar; AUDIT_LABELS_EN[k] ??= en; }

// Actions whose last word is a variable (an account action, a partner step, a commission step...).
const DYNAMIC: [string, string, string][] = [
  ['admin.account.', 'حساب موظف', 'Staff account'],
  ['compliance.', 'سجل الامتثال', 'Compliance register'],
  ['partner.project.', 'مشروع شريك', 'Partner project'],
  ['partner.commission.', 'عمولة شريك', 'Partner commission'],
  ['partner.', 'شريك', 'Partner'],
];

/** True when the action has a name in the log: its own label, or a known family with a variable last word. */
export function hasAuditLabel(action: string): boolean {
  return action in AUDIT_LABELS || DYNAMIC.some(([p]) => action.startsWith(p));
}

export function auditLabel(action: string, lang: AdminLang = 'ar'): string {
  const own = (lang === 'en' ? AUDIT_LABELS_EN : AUDIT_LABELS)[action];
  if (own) return own;
  const d = DYNAMIC.find(([p]) => action.startsWith(p));
  return d ? `${lang === 'en' ? d[2] : d[1]}: ${action.slice(d[0].length)}` : action;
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
/** The title of a row: a recorded change is named by what it changed ("Change: Escrow contract pause"), any other row by its action. */
export function rowTitle(r: { action: string; detail?: Record<string, unknown> | null }, lang: AdminLang = 'ar'): string {
  if (r.action !== 'admin.write') return auditLabel(r.action, lang);
  const p = pathLabel(r.detail?.path, lang === 'en' ? 'en' : 'ar');
  const del = r.detail?.method === 'DELETE';
  return lang === 'en' ? `${del ? 'Delete' : 'Change'}: ${p}` : `${del ? 'حذف' : 'تعديل'}: ${p}`;
}

export function auditSummary(action: string, detail: Record<string, unknown> | null | undefined, lang: AdminLang = 'ar'): string {
  const d = detail ?? {};
  switch (action) {
    case 'property.edit': return [s(d.title), d.shariah === true ? w('shariahOn', lang) : d.shariah === false ? w('shariahOff', lang) : '', s(d.changes)].filter(Boolean).join(' · ');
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
    case 'payment.recover': return [s(d.paymentId), s(d.result)].filter(Boolean).join(' · ');
    case 'payout.paid': return [s(d.id), s(d.note)].filter(Boolean).join(' · ');
    case 'admin.write': { const who = s(d.name) || s(d.actor); const role = s(d.role); return role && role.toLowerCase() !== who.toLowerCase() ? `${who} (${role})` : who; }
    case 'user.ban': case 'user.unban': return [d.username ? `@${s(d.username)}` : '', s(d.reason)].filter(Boolean).join(' · ');
    case 'legal.save': return s(d.country);
    case 'distribution.approve': return w('paidHeld', lang, s(d.paid), s(d.held));
    case 'contract.terms': return `${w('revision', lang, s(d.revision))}${d.note ? ' · ' + s(d.note) : ''}`;
    case 'texts.save': return [s(d.page), s(d.lang)].filter(Boolean).join(' · ');
    default: return s(d.title) || s(d.username) || s(d.id) || s(d.kind);
  }
}
