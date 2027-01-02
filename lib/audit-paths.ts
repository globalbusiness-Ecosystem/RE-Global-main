// What a recorded admin change (action "admin.write") was about, read from the route it went through: a name in both languages and how
// risky it is. A new admin route that writes must be named here (a test walks app/api/admin and fails otherwise). Pure.

export type PathRisk = 'critical' | 'important' | 'info';
type Entry = readonly [ar: string, en: string, risk: PathRisk];

const PATHS: Record<string, Entry> = {
  about: ['صفحة عن المنصة', 'About page', 'info'],
  admins: ['حسابات الموظفين', 'Staff accounts', 'critical'],
  announcements: ['الإعلانات', 'Announcements', 'info'],
  'app-icon': ['أيقونة التطبيق', 'App icon', 'info'],
  'audio-upload-url': ['رفع ملف صوت', 'Audio upload', 'info'],
  badges: ['الشارات', 'Badges', 'info'],
  'badge-overrides': ['شارة عضو بعينه (يدوي)', 'A member\'s badge, set by hand', 'important'],
  blocks: ['حجب تواريخ العقار', 'Date blocks', 'important'],
  bookings: ['الحجوزات', 'Bookings', 'important'],
  branding: ['الهوية البصرية', 'Branding', 'info'],
  cancellation: ['سياسة الإلغاء', 'Cancellation policy', 'important'],
  'card-orders': ['طلبات البطاقة', 'Card orders', 'critical'],
  celebration: ['الاحتفال', 'Celebration', 'info'],
  'compliance-register': ['سجل الامتثال', 'Compliance register', 'important'],
  content: ['المحتوى', 'Content', 'info'],
  'contract-paused': ['إيقاف عقد الضمان', 'Escrow contract pause', 'critical'],
  'contract-record': ['سجل بيانات العقد', 'Contract record', 'info'],
  'arbiter-request': ['تجميع توقيعات المحكّمين (قراءة فقط)', 'Collect arbiter signatures (read only)', 'info'],
  trustline: ['السماح لمحفظة باستلام توكن (trustline)', 'Let a wallet hold a token (trustline)', 'critical'],
  'project-contract': ['عقود المشاريع على السلسلة', 'Project contracts on chain', 'critical'],
  'tx-submit': ['إرسال معاملة موقّعة للشبكة', 'Send a signed transaction to the network', 'critical'],
  'tx-build': ['تجهيز معاملة للتوقيع (محاكاة فقط)', 'Prepare a transaction for signing (simulation only)', 'info'],
  'contract-settings': ['إعدادات عقد الضمان', 'Escrow contract settings', 'critical'],
  'contract-terms': ['شروط العقد', 'Contract terms', 'important'],
  'contracts/anchor': ['تثبيت العقد', 'Contract anchor', 'critical'],
  'deal-binding': ['ربط الصفقات', 'Deal binding', 'important'],
  'deal-reconcile': ['تسوية الصفقات', 'Deal reconciliation', 'important'],
  'reconciliation': ['المطابقة مع الشبكة', 'Comparison with the network', 'important'],
  'deployed-contracts': ['العقود المفعّلة', 'Active contracts', 'critical'],
  'display-settings': ['إعدادات العرض', 'Display settings', 'info'],
  distributions: ['توزيع الأرباح', 'Profit distributions', 'critical'],
  'emergency-drill': ['تمرين الطوارئ', 'Emergency drill', 'important'],
  'escrow-config': ['إعدادات الضمان', 'Escrow settings', 'critical'],
  founder: ['صفحة المؤسس', 'Founder page', 'info'],
  geocode: ['تحديد الموقع', 'Location lookup', 'info'],
  holdings: ['حصص المستخدمين', 'User shares', 'critical'],
  'home-features': ['مميزات الصفحة الرئيسية', 'Home features', 'info'],
  'kyc-four-eyes': ['مراجعة الهوية بعينين', 'Identity four-eyes', 'critical'],
  'kyc-policy': ['سياسة الهوية', 'Identity policy', 'critical'],
  'kyc-retention': ['مدة حفظ الهوية', 'Identity retention', 'critical'],
  'kyc-vault': ['خزنة الهوية', 'Identity vault', 'critical'],
  'kyc-watchlist': ['قائمة المراقبة', 'Watchlist', 'critical'],
  kyc: ['مراجعة الهوية', 'Identity review', 'critical'],
  legal: ['الأحكام القانونية', 'Legal terms', 'important'],
  'listing-reports': ['بلاغات السوق', 'Market reports', 'important'],
  'lock-image': ['تثبيت صورة', 'Pin an image', 'info'],
  'market-settings': ['إعدادات السوق', 'Market settings', 'critical'],
  market: ['السوق', 'Market', 'important'],
  'money-plan': ['خطة الأموال', 'Money plan', 'critical'],
  'notify-test': ['اختبار الإشعارات', 'Notification test', 'info'],
  'partner-commissions': ['عمولات الشركاء', 'Partner commissions', 'important'],
  'partner-program': ['برنامج الشركاء', 'Partner program', 'important'],
  'partner-projects': ['مشاريع الشركاء', 'Partner projects', 'important'],
  'partner-referrals': ['إحالات الشركاء', 'Partner referrals', 'important'],
  partners: ['الشركاء', 'Partners', 'important'],
  'passkey-reset': ['إعادة تعيين مفاتيح المرور', 'Passkey reset', 'critical'],
  'passkeys/register': ['تسجيل مفتاح مرور', 'Passkey registration', 'critical'],
  passkeys: ['مفاتيح المرور', 'Passkeys', 'critical'],
  payouts: ['المدفوعات', 'Payouts', 'critical'],
  'payment-recovery': ['استرجاع الدفعات', 'Payment recovery', 'critical'],
  'platform-mode': ['وضع المنصة', 'Platform mode', 'critical'],
  pricing: ['سعر Pi', 'Pi price', 'critical'],
  projects: ['مشاريع الوحدات', 'Unit projects', 'important'],
  properties: ['العقارات', 'Properties', 'important'],
  'property-owner': ['مالك العقار', 'Property owner', 'important'],
  'property-path': ['مسار العقار', 'Property path', 'important'],
  reviews: ['التقييمات', 'Reviews', 'info'],
  'revoke-sessions': ['إنهاء الجلسات', 'Session revocation', 'critical'],
  rewards: ['المكافآت', 'Rewards', 'important'],
  'security-lab': ['معمل الأمان', 'Security lab', 'important'],
  'staff-security': ['أمان الموظفين', 'Staff security', 'critical'],
  texts: ['النصوص', 'Texts', 'info'],
  'token-state': ['حالة التوكن', 'Token state', 'critical'],
  tours: ['الجولات', 'Tours', 'info'],
  translate: ['الترجمة', 'Translation', 'info'],
  'ttl-extend': ['تمديد صلاحية تخزين عقد بمحفظة', 'Extend a contract\'s storage lifetime with a wallet', 'critical'],
  'wallet-balances': ['أرصدة المحافظ وعملاتها', 'Wallet balances and coins', 'info'],
  ttl: ['صلاحية التخزين', 'Storage lifetime', 'important'],
  'upload-contract': ['رفع عقد', 'Contract upload', 'important'],
  'upload-image': ['رفع صورة', 'Image upload', 'info'],
  users: ['المستخدمون', 'Users', 'critical'],
  'video-upload-url': ['رفع فيديو', 'Video upload', 'info'],
  'wallet-readiness': ['فحص جاهزية المحافظ', 'Wallet readiness check', 'info'],
  'wallet-blocklist': ['المحافظ المحظورة', 'Blocked wallets', 'critical'],
};

// Longest key first, so "passkeys/register" is found before "passkeys".
const KEYS = Object.keys(PATHS).sort((a, b) => b.length - a.length);

/** The key of an admin route path ("/api/admin/contract-paused?x=1" → "contract-paused"), or '' when it is not named. */
export function pathKey(path: unknown): string {
  const p = (typeof path === 'string' ? path : '').split('?')[0].replace(/^\/?api\/admin\//, '').replace(/\/+$/, '');
  return KEYS.find((k) => p === k || p.startsWith(`${k}/`)) ?? '';
}

export const hasPathLabel = (path: unknown): boolean => pathKey(path) !== '';
export const pathKeys = (): string[] => Object.keys(PATHS);

/** The readable name of the route in the shown language; the raw route when it is not named. */
export function pathLabel(path: unknown, lang: 'ar' | 'en' = 'ar'): string {
  const k = pathKey(path);
  if (!k) return (typeof path === 'string' ? path : '').replace(/^\/?api\/admin\//, '').slice(0, 60);
  return lang === 'en' ? PATHS[k][1] : PATHS[k][0];
}

/** An unnamed route counts as routine, but the test keeps that from happening. */
export const pathRisk = (path: unknown): PathRisk => PATHS[pathKey(path)]?.[2] ?? 'info';
