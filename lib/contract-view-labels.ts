import type { NavLanguage } from './nav-i18n';
import { CONTRACTS_I18N } from './contracts-i18n';
import type { ContractKind } from './contract-kind';

// Texts of the contract detail card (components/contract-detail-view.tsx), in all 7 languages.
// The downloadable PDF stays in English (its font cannot draw Arabic, Urdu or Chinese); {role} is the buyer/tenant/... word.
type Row = Record<NavLanguage, string>;
const LANGS: NavLanguage[] = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'];

export const CONTRACT_VIEW_LABELS = {
  unitCode: { en: 'Unit', ar: 'الوحدة', fr: 'Lot', es: 'Unidad', pt: 'Unidade', ur: 'یونٹ', zh: '单元' },
  unitNumber: { en: 'Unit number', ar: 'رقم الوحدة', fr: 'Numéro de lot', es: 'Número de unidad', pt: 'Número da unidade', ur: 'یونٹ نمبر', zh: '单元号' },
  unitFloor: { en: 'Floor', ar: 'الدور', fr: 'Étage', es: 'Planta', pt: 'Piso', ur: 'منزل', zh: '楼层' },
  unitBuilding: { en: 'Building', ar: 'المبنى', fr: 'Bâtiment', es: 'Edificio', pt: 'Edifício', ur: 'عمارت', zh: '楼栋' },
  contractNo: { en: 'Contract №', ar: 'عقد رقم', fr: 'Contrat n°', es: 'Contrato n.º', pt: 'Contrato n.º', ur: 'معاہدہ نمبر', zh: '合同编号' },
  downloadPdf: { en: 'Download as PDF', ar: 'تحميل PDF', fr: 'Télécharger en PDF', es: 'Descargar en PDF', pt: 'Baixar em PDF', ur: 'PDF ڈاؤن لوڈ کریں', zh: '下载 PDF' },
  type: { en: 'Type', ar: 'النوع', fr: 'Type', es: 'Tipo', pt: 'Tipo', ur: 'قسم', zh: '类型' },
  amount: { en: 'Amount', ar: 'المبلغ', fr: 'Montant', es: 'Importe', pt: 'Valor', ur: 'رقم', zh: '金额' },
  status: { en: 'Status', ar: 'الحالة', fr: 'Statut', es: 'Estado', pt: 'Estado', ur: 'حیثیت', zh: '状态' },
  signatures: { en: 'Signatures', ar: 'التوقيعات', fr: 'Signatures', es: 'Firmas', pt: 'Assinaturas', ur: 'دستخط', zh: '签名' },
  partyA: { en: 'Party A · {role}', ar: 'الطرف الأول · {role}', fr: 'Partie A · {role}', es: 'Parte A · {role}', pt: 'Parte A · {role}', ur: 'فریق اول · {role}', zh: '甲方 · {role}' },
  partyB: { en: 'Party B · RE Global Platform', ar: 'الطرف الثاني · منصة RE Global', fr: 'Partie B · Plateforme RE Global', es: 'Parte B · Plataforma RE Global', pt: 'Parte B · Plataforma RE Global', ur: 'فریق دوم · RE Global پلیٹ فارم', zh: '乙方 · RE Global 平台' },
  verifiedPi: { en: 'Verified via Pi payment', ar: 'تم التحقق عبر دفعة Pi', fr: 'Vérifié via le paiement Pi', es: 'Verificado mediante el pago con Pi', pt: 'Verificado pelo pagamento em Pi', ur: 'Pi ادائیگی کے ذریعے تصدیق شدہ', zh: '已通过 Pi 支付验证' },
  verifiedCard: { en: 'Identity verified · paid by card', ar: 'تم التحقق من الهوية · دفع بالبطاقة', fr: 'Identité vérifiée · payé par carte', es: 'Identidad verificada · pagado con tarjeta', pt: 'Identidade verificada · pago com cartão', ur: 'شناخت کی تصدیق · کارڈ سے ادائیگی', zh: '身份已验证 · 银行卡支付' },
  nameOnRecord: { en: 'Name on record', ar: 'الاسم المسجّل', fr: 'Nom enregistré', es: 'Nombre registrado', pt: 'Nome registado', ur: 'درج شدہ نام', zh: '登记姓名' },
  inviteCode: { en: 'Personal invite code', ar: 'رمز الدعوة الشخصي', fr: "Code d'invitation personnel", es: 'Código de invitación personal', pt: 'Código de convite pessoal', ur: 'ذاتی دعوتی کوڈ', zh: '个人邀请码' },
  paymentId: { en: 'Payment ID', ar: 'رقم الدفعة', fr: 'ID de paiement', es: 'ID de pago', pt: 'ID do pagamento', ur: 'ادائیگی کی شناخت', zh: '支付编号' },
  transactionId: { en: 'Transaction ID', ar: 'رقم المعاملة', fr: 'ID de transaction', es: 'ID de transacción', pt: 'ID da transação', ur: 'ٹرانزیکشن کی شناخت', zh: '交易编号' },
  edSigned: { en: 'Ed25519 signed', ar: 'موقّع بـ Ed25519', fr: 'Signé Ed25519', es: 'Firmado con Ed25519', pt: 'Assinado com Ed25519', ur: 'Ed25519 سے دستخط شدہ', zh: '已用 Ed25519 签名' },
  notSigned: { en: 'Not yet signed', ar: 'لم يُوقَّع بعد', fr: 'Pas encore signé', es: 'Aún sin firmar', pt: 'Ainda não assinado', ur: 'ابھی دستخط نہیں ہوئے', zh: '尚未签名' },
  publicKey: { en: 'Public key', ar: 'المفتاح العام', fr: 'Clé publique', es: 'Clave pública', pt: 'Chave pública', ur: 'عوامی کلید', zh: '公钥' },
  documentHash: { en: 'Document hash', ar: 'بصمة المستند', fr: 'Empreinte du document', es: 'Hash del documento', pt: 'Hash do documento', ur: 'دستاویز کا ہیش', zh: '文档哈希' },
  linkedVerification: { en: 'Linked verification', ar: 'التحقق المرتبط', fr: 'Vérification liée', es: 'Verificación vinculada', pt: 'Verificação vinculada', ur: 'منسلک تصدیق', zh: '关联验证' },
  scanBefore: { en: 'Scan to open the public, no-login record for ', ar: 'امسح الرمز لفتح السجل العام (بدون تسجيل دخول) الخاص بـ ', fr: 'Scannez pour ouvrir le dossier public, sans connexion, de ', es: 'Escanea para abrir el registro público, sin iniciar sesión, de ', pt: 'Digitalize para abrir o registo público, sem login, de ', ur: 'لاگ اِن کے بغیر عوامی ریکارڈ کھولنے کے لیے اسکین کریں: ', zh: '扫码打开无需登录的公开记录：' },
  scanAfter: { en: ' — this contract and its property.', ar: ' — العقد والعقار.', fr: ' — ce contrat et son bien.', es: ' — este contrato y su propiedad.', pt: ' — este contrato e o seu imóvel.', ur: ' — یہ معاہدہ اور اس کی جائیداد۔', zh: '（本合同及其房产）。' },
  certOnRecord: { en: '✓ Linked inspection certificate on record', ar: '✓ شهادة الفحص المرتبطة مسجّلة', fr: '✓ Certificat d’inspection lié enregistré', es: '✓ Certificado de inspección vinculado registrado', pt: '✓ Certificado de inspeção vinculado registado', ur: '✓ منسلک معائنہ سرٹیفکیٹ ریکارڈ پر موجود ہے', zh: '✓ 已记录关联的检验证书' },
  fullText: { en: 'Full contract text', ar: 'نص العقد الكامل', fr: 'Texte complet du contrat', es: 'Texto completo del contrato', pt: 'Texto completo do contrato', ur: 'معاہدے کا مکمل متن', zh: '合同全文' },
  privTitle: { en: 'Your private details', ar: 'بياناتك الخاصة', fr: 'Vos données privées', es: 'Tus datos privados', pt: 'Os seus dados privados', ur: 'آپ کی نجی معلومات', zh: '您的私密信息' },
  privNote: { en: 'Only you can see this. The public contract shows only the last 4 characters of your ID and a fingerprint.', ar: 'أنت فقط من يراها. العقد المنشور يعرض آخر 4 خانات من هويتك وبصمة فقط.', fr: 'Visible par vous seul. Le contrat public ne montre que les 4 derniers caractères de votre pièce et une empreinte.', es: 'Solo tú puedes verlo. El contrato público muestra solo los últimos 4 caracteres de tu documento y una huella.', pt: 'Só você pode ver. O contrato público mostra apenas os últimos 4 caracteres do seu documento e uma impressão digital.', ur: 'صرف آپ دیکھ سکتے ہیں۔ عوامی معاہدے میں آپ کے شناختی نمبر کے آخری 4 حروف اور ایک فنگر پرنٹ ہوتا ہے۔', zh: '仅您本人可见。公开合同只显示证件号后 4 位和一个指纹。' },
  privShow: { en: 'Show my details', ar: 'إظهار بياناتي', fr: 'Afficher mes données', es: 'Mostrar mis datos', pt: 'Mostrar os meus dados', ur: 'میری معلومات دکھائیں', zh: '显示我的信息' },
  privHide: { en: 'Hide', ar: 'إخفاء', fr: 'Masquer', es: 'Ocultar', pt: 'Ocultar', ur: 'چھپائیں', zh: '隐藏' },
  privName: { en: 'Legal name', ar: 'الاسم القانوني', fr: 'Nom légal', es: 'Nombre legal', pt: 'Nome legal', ur: 'قانونی نام', zh: '法定姓名' },
  privId: { en: 'ID number', ar: 'رقم الهوية', fr: 'Numéro de pièce', es: 'Número de documento', pt: 'Número do documento', ur: 'شناختی نمبر', zh: '证件号码' },
  privPhone: { en: 'Phone', ar: 'الهاتف', fr: 'Téléphone', es: 'Teléfono', pt: 'Telefone', ur: 'فون', zh: '电话' },
  privMatch: { en: '✓ Matches the fingerprint signed in the contract', ar: '✓ مطابقة للبصمة الموقّعة داخل العقد', fr: '✓ Correspond à l’empreinte signée dans le contrat', es: '✓ Coincide con la huella firmada en el contrato', pt: '✓ Corresponde à impressão digital assinada no contrato', ur: '✓ معاہدے میں دستخط شدہ فنگر پرنٹ سے مطابقت', zh: '✓ 与合同中签署的指纹一致' },
  privMismatch: { en: 'Does not match the contract fingerprint — contact support', ar: 'لا تطابق بصمة العقد — تواصل مع الدعم', fr: 'Ne correspond pas à l’empreinte du contrat — contactez le support', es: 'No coincide con la huella del contrato — contacta con soporte', pt: 'Não corresponde à impressão digital do contrato — contacte o suporte', ur: 'معاہدے کے فنگر پرنٹ سے مطابقت نہیں — سپورٹ سے رابطہ کریں', zh: '与合同指纹不一致——请联系支持' },
  chainTitle: { en: 'On-chain guarantee', ar: 'الضمان على السلسلة', fr: 'Garantie sur la blockchain', es: 'Garantía en la cadena', pt: 'Garantia na cadeia', ur: 'بلاک چین پر ضمانت', zh: '链上担保' },
  chainTest: { en: 'Test network · not yet active for payments', ar: 'شبكة تجريبية · غير مفعّل للدفع بعد', fr: 'Réseau de test · pas encore actif pour les paiements', es: 'Red de prueba · aún no activo para pagos', pt: 'Rede de teste · ainda não ativo para pagamentos', ur: 'ٹیسٹ نیٹ ورک · ادائیگیوں کے لیے ابھی فعال نہیں', zh: '测试网络 · 暂未用于支付' },
  chainSigners: { en: '{k} of {n} signatures needed to release', ar: 'يلزم {k} من {n} توقيعات للصرف', fr: '{k} signatures sur {n} pour débloquer', es: '{k} de {n} firmas para liberar', pt: '{k} de {n} assinaturas para liberar', ur: 'رقم جاری کرنے کے لیے {n} میں سے {k} دستخط درکار', zh: '放款需要 {n} 个签名中的 {k} 个' },
  chainContract: { en: 'Smart contract', ar: 'العقد الذكي', fr: 'Contrat intelligent', es: 'Contrato inteligente', pt: 'Contrato inteligente', ur: 'اسمارٹ کنٹریکٹ', zh: '智能合约' },
  chainDeal: { en: 'Deal number', ar: 'رقم الصفقة', fr: 'N° de transaction', es: 'N.º de operación', pt: 'N.º da operação', ur: 'ڈیل نمبر', zh: '交易编号' },
  chainScan: { en: 'Scan to open the public page of this smart contract.', ar: 'امسح الرمز لفتح الصفحة العامة لهذا العقد الذكي.', fr: 'Scannez pour ouvrir la page publique de ce contrat intelligent.', es: 'Escanea para abrir la página pública de este contrato inteligente.', pt: 'Leia para abrir a página pública deste contrato inteligente.', ur: 'اس اسمارٹ کنٹریکٹ کا عوامی صفحہ کھولنے کے لیے اسکین کریں۔', zh: '扫描以打开此智能合约的公开页面。' },
  chainDownload: { en: 'Download proof file (JSON)', ar: 'تحميل ملف الإثبات (JSON)', fr: 'Télécharger le fichier de preuve (JSON)', es: 'Descargar el archivo de prueba (JSON)', pt: 'Baixar o ficheiro de prova (JSON)', ur: 'ثبوت کی فائل ڈاؤن لوڈ کریں (JSON)', zh: '下载证明文件 (JSON)' },
  chainNotFound: { en: 'Smart contract not found', ar: 'العقد الذكي غير موجود', fr: 'Contrat intelligent introuvable', es: 'Contrato inteligente no encontrado', pt: 'Contrato inteligente não encontrado', ur: 'اسمارٹ کنٹریکٹ نہیں ملا', zh: '未找到智能合约' },
  chainNotFoundHelp: { en: 'This link may be invalid, or the contract is not shown publicly.', ar: 'قد يكون الرابط غير صحيح، أو أن العقد غير معروض للعامة.', fr: 'Ce lien est peut-être invalide, ou le contrat n’est pas affiché publiquement.', es: 'Puede que el enlace no sea válido o que el contrato no se muestre públicamente.', pt: 'O link pode ser inválido ou o contrato não é exibido publicamente.', ur: 'ہو سکتا ہے لنک درست نہ ہو، یا کنٹریکٹ عوامی طور پر نہیں دکھایا جاتا۔', zh: '链接可能无效，或该合约未公开显示。' },
  chainDefaultName: { en: 'Escrow smart contract', ar: 'العقد الذكي للضمان', fr: 'Contrat intelligent de séquestre', es: 'Contrato inteligente de depósito en garantía', pt: 'Contrato inteligente de custódia', ur: 'ایسکرو اسمارٹ کنٹریکٹ', zh: '托管智能合约' },
  chainNetwork: { en: 'Network', ar: 'الشبكة', fr: 'Réseau', es: 'Red', pt: 'Rede', ur: 'نیٹ ورک', zh: '网络' },
  chainStatus: { en: 'Status', ar: 'الحالة', fr: 'Statut', es: 'Estado', pt: 'Estado', ur: 'حیثیت', zh: '状态' },
  chainType: { en: 'Type', ar: 'النوع', fr: 'Type', es: 'Tipo', pt: 'Tipo', ur: 'قسم', zh: '类型' },
  chainRequired: { en: 'Signatures required', ar: 'التوقيعات المطلوبة', fr: 'Signatures requises', es: 'Firmas requeridas', pt: 'Assinaturas necessárias', ur: 'مطلوب دستخط', zh: '所需签名数' },
  chainHash: { en: 'Code hash (wasm)', ar: 'بصمة الكود (wasm)', fr: 'Empreinte du code (wasm)', es: 'Huella del código (wasm)', pt: 'Impressão digital do código (wasm)', ur: 'کوڈ کا ہیش (wasm)', zh: '代码哈希 (wasm)' },
  chainHashNone: { en: 'not recorded yet', ar: 'لم تُسجَّل بعد', fr: 'pas encore enregistrée', es: 'aún no registrada', pt: 'ainda não registada', ur: 'ابھی درج نہیں', zh: '尚未记录' },
  chainStatus_test: { en: 'Test', ar: 'تجريبي', fr: 'Test', es: 'Prueba', pt: 'Teste', ur: 'ٹیسٹ', zh: '测试' },
  chainStatus_candidate: { en: 'Candidate', ar: 'مرشّح', fr: 'Candidat', es: 'Candidato', pt: 'Candidato', ur: 'امیدوار', zh: '候选' },
  chainStatus_retired: { en: 'Retired', ar: 'متوقف', fr: 'Retiré', es: 'Retirado', pt: 'Descontinuado', ur: 'بند', zh: '已停用' },
  chainKind_deal: { en: 'Deal escrow (arbiters)', ar: 'ضمان الصفقات (بمحكّمين)', fr: 'Séquestre de transaction (arbitres)', es: 'Depósito de operación (árbitros)', pt: 'Custódia de operação (árbitros)', ur: 'ڈیل ایسکرو (ثالث)', zh: '交易托管（仲裁人）' },
  chainKind_escrow: { en: 'Escrow', ar: 'الضمان', fr: 'Séquestre', es: 'Depósito en garantía', pt: 'Custódia', ur: 'ایسکرو', zh: '托管' },
  chainKind_shares: { en: 'Shares', ar: 'الحصص', fr: 'Parts', es: 'Participaciones', pt: 'Quotas', ur: 'حصص', zh: '份额' },
  chainKind_registry: { en: 'Ownership registry', ar: 'سجل الملكية', fr: 'Registre de propriété', es: 'Registro de propiedad', pt: 'Registo de propriedade', ur: 'ملکیت کا رجسٹر', zh: '所有权登记' },
  chainNotice: { en: 'This refers to a smart contract on the Pi test network. It holds and moves no real money and is not yet active for payments.', ar: 'هذا العقد الذكي موجود على شبكة Pi التجريبية. لا يحتفظ بأموال حقيقية ولا ينقلها، وغير مفعّل للدفع بعد.', fr: 'Il s’agit d’un contrat intelligent sur le réseau de test Pi. Il ne détient ni ne déplace d’argent réel et n’est pas encore actif pour les paiements.', es: 'Es un contrato inteligente en la red de prueba de Pi. No guarda ni mueve dinero real y aún no está activo para pagos.', pt: 'Este é um contrato inteligente na rede de teste Pi. Não guarda nem move dinheiro real e ainda não está ativo para pagamentos.', ur: 'یہ Pi ٹیسٹ نیٹ ورک پر ایک اسمارٹ کنٹریکٹ ہے۔ اس میں حقیقی رقم نہیں رکھی جاتی اور نہ منتقل ہوتی ہے، اور یہ ادائیگیوں کے لیے ابھی فعال نہیں۔', zh: '这是 Pi 测试网络上的智能合约，不持有也不转移真实资金，暂未用于支付。' },
  chainOpen: { en: 'Open the public page', ar: 'افتح الصفحة العامة', fr: 'Ouvrir la page publique', es: 'Abrir la página pública', pt: 'Abrir a página pública', ur: 'عوامی صفحہ کھولیں', zh: '打开公开页面' },
  guardTitle: { en: 'This property is guarded by a smart contract', ar: 'هذا العقار محمي بعقد ذكي', fr: 'Ce bien est protégé par un contrat intelligent', es: 'Esta propiedad está protegida por un contrato inteligente', pt: 'Este imóvel é protegido por um contrato inteligente', ur: 'یہ جائیداد ایک اسمارٹ کنٹریکٹ سے محفوظ ہے', zh: '该房产由智能合约担保' },
  guardPay: { en: 'Your payment is guarded by this smart contract.', ar: 'دفعتك محمية بهذا العقد الذكي.', fr: 'Votre paiement est protégé par ce contrat intelligent.', es: 'Tu pago está protegido por este contrato inteligente.', pt: 'O seu pagamento é protegido por este contrato inteligente.', ur: 'آپ کی ادائیگی اس اسمارٹ کنٹریکٹ سے محفوظ ہے۔', zh: '您的付款由此智能合约担保。' },
  protectTitle: { en: 'Your protections', ar: 'حمايتك', fr: 'Vos protections', es: 'Tus protecciones', pt: 'As suas proteções', ur: 'آپ کا تحفظ', zh: '您的保障' },
  p_locked: { en: 'Your money is held by the contract, not by the platform, and moves only by the agreed steps.', ar: 'أموالك محفوظة في العقد وليست لدى المنصة، ولا تتحرك إلا بالخطوات المتفق عليها.', fr: 'Votre argent est détenu par le contrat, pas par la plateforme, et ne bouge que selon les étapes convenues.', es: 'Tu dinero lo guarda el contrato, no la plataforma, y solo se mueve según los pasos acordados.', pt: 'O seu dinheiro fica no contrato, não na plataforma, e só se move pelos passos acordados.', ur: 'آپ کی رقم معاہدے کے پاس محفوظ رہتی ہے، پلیٹ فارم کے پاس نہیں، اور صرف طے شدہ مراحل کے مطابق ہی منتقل ہوتی ہے۔', zh: '您的资金由合约保管而非平台保管，只会按约定的步骤流转。' },
  p_refund: { en: 'If the deal is not completed by its deadline (never longer than {days} days), the buyer can take back what was not agreed.', ar: 'إذا لم تُنجز الصفقة في موعدها النهائي (وهو لا يتجاوز {days} يومًا)، يستطيع المشتري استرداد ما لم يتم الاتفاق عليه.', fr: 'Si l’accord n’est pas conclu avant l’échéance (jamais plus de {days} jours), l’acheteur peut récupérer ce qui n’a pas été validé.', es: 'Si el trato no se completa antes del plazo (nunca más de {days} días), el comprador puede recuperar lo que no se acordó.', pt: 'Se o negócio não for concluído até ao prazo (nunca superior a {days} dias), o comprador pode recuperar o que não foi acordado.', ur: 'اگر سودا مقررہ مدت (زیادہ سے زیادہ {days} دن) تک مکمل نہ ہو تو خریدار وہ رقم واپس لے سکتا ہے جس پر اتفاق نہیں ہوا۔', zh: '如果交易未在截止日期前完成（最长不超过 {days} 天），买方可以取回尚未达成一致的款项。' },
  p_dispute: { en: 'Before the deadline, the buyer or the seller can open a dispute. The money is then frozen until it is settled.', ar: 'قبل الموعد النهائي يستطيع المشتري أو البائع فتح نزاع، وعندها تُجمَّد الأموال إلى حين الفصل فيه.', fr: 'Avant l’échéance, l’acheteur ou le vendeur peut ouvrir un litige. L’argent est alors gelé jusqu’à sa résolution.', es: 'Antes del plazo, el comprador o el vendedor puede abrir una disputa. El dinero queda congelado hasta que se resuelva.', pt: 'Antes do prazo, o comprador ou o vendedor pode abrir uma disputa. O dinheiro fica congelado até ser resolvida.', ur: 'مقررہ مدت سے پہلے خریدار یا بیچنے والا تنازع شروع کر سکتا ہے۔ فیصلے تک رقم منجمد رہتی ہے۔', zh: '截止日期前，买方或卖方可以发起争议，争议解决前资金将被冻结。' },
  p_majority: { en: 'A dispute is decided by {k} of {n} independent arbiters, never by one person alone.', ar: 'يفصل في النزاع {k} من {n} محكّمين مستقلين، وليس شخصًا واحدًا.', fr: 'Un litige est tranché par {k} arbitres indépendants sur {n}, jamais par une seule personne.', es: 'Una disputa la deciden {k} de {n} árbitros independientes, nunca una sola persona.', pt: 'Uma disputa é decidida por {k} de {n} árbitros independentes, nunca por uma só pessoa.', ur: 'تنازع کا فیصلہ {n} میں سے {k} آزاد ثالث کرتے ہیں، کوئی ایک شخص اکیلا نہیں۔', zh: '争议由 {n} 名独立仲裁人中的 {k} 名共同裁决，绝不由一人单独决定。' },
  p_expiry: { en: 'If the arbiters do not decide within {expiryDays} days, anyone can trigger an even split of the frozen money, so it is never locked forever.', ar: 'إذا لم يفصل المحكّمون خلال {expiryDays} يومًا، يمكن لأي شخص تفعيل تقسيم المبلغ المجمّد مناصفةً، فلا يبقى مقفلًا إلى الأبد.', fr: 'Si les arbitres ne tranchent pas sous {expiryDays} jours, chacun peut déclencher un partage égal de l’argent gelé : il n’est jamais bloqué pour toujours.', es: 'Si los árbitros no deciden en {expiryDays} días, cualquiera puede activar un reparto a partes iguales del dinero congelado: nunca queda bloqueado para siempre.', pt: 'Se os árbitros não decidirem em {expiryDays} dias, qualquer pessoa pode acionar a divisão a meio do dinheiro congelado: nunca fica bloqueado para sempre.', ur: 'اگر ثالث {expiryDays} دن میں فیصلہ نہ کریں تو کوئی بھی منجمد رقم کو آدھا آدھا تقسیم کروا سکتا ہے، یوں رقم ہمیشہ کے لیے بند نہیں رہتی۔', zh: '如果仲裁人在 {expiryDays} 天内未作裁决，任何人都可以触发将冻结资金对半分配，资金不会被永久锁死。' },
  p_fee: { en: 'The service fee can never be higher than {pct}%. The limit is written in the contract code.', ar: 'لا يمكن أن تتجاوز رسوم الخدمة {pct}%، وهذا الحد مكتوب في كود العقد.', fr: 'Les frais de service ne peuvent jamais dépasser {pct} %. Cette limite est inscrite dans le code du contrat.', es: 'La comisión de servicio nunca puede superar el {pct} %. El límite está escrito en el código del contrato.', pt: 'A taxa de serviço nunca pode ser superior a {pct}%. O limite está escrito no código do contrato.', ur: 'سروس فیس کبھی {pct}% سے زیادہ نہیں ہو سکتی۔ یہ حد معاہدے کے کوڈ میں لکھی ہوئی ہے۔', zh: '服务费绝不会超过 {pct}%，该上限已写入合约代码。' },
  p_immutable: { en: 'The contract cannot be upgraded or altered after it is published.', ar: 'لا يمكن ترقية العقد أو تغييره بعد نشره.', fr: 'Le contrat ne peut être ni mis à jour ni modifié après sa publication.', es: 'El contrato no se puede actualizar ni modificar tras su publicación.', pt: 'O contrato não pode ser atualizado nem alterado depois de publicado.', ur: 'اشاعت کے بعد معاہدے کو اپ گریڈ یا تبدیل نہیں کیا جا سکتا۔', zh: '合约发布后无法升级或修改。' },
  p_timelock: { en: 'Any change that could raise risk must wait {hours} hours before it can take effect.', ar: 'أي تغيير قد يرفع المخاطر ينتظر {hours} ساعة قبل أن يصبح ساريًا.', fr: 'Toute modification pouvant accroître le risque doit attendre {hours} heures avant de prendre effet.', es: 'Cualquier cambio que pueda aumentar el riesgo debe esperar {hours} horas antes de aplicarse.', pt: 'Qualquer alteração que possa aumentar o risco tem de esperar {hours} horas antes de produzir efeito.', ur: 'خطرہ بڑھا سکنے والی کوئی بھی تبدیلی نافذ ہونے سے پہلے {hours} گھنٹے انتظار کرتی ہے۔', zh: '任何可能增加风险的更改，都必须等待 {hours} 小时才能生效。' },
  p_supply: { en: 'The number of shares is fixed: the contract has no way to create or destroy shares.', ar: 'عدد الحصص ثابت: لا يوجد في العقد ما يسمح بإنشاء حصص جديدة أو إتلافها.', fr: 'Le nombre de parts est fixe : le contrat ne permet ni d’en créer ni d’en détruire.', es: 'El número de participaciones es fijo: el contrato no puede crear ni destruir participaciones.', pt: 'O número de quotas é fixo: o contrato não tem forma de criar nem destruir quotas.', ur: 'حصص کی تعداد مقرر ہے: معاہدے میں نئے حصص بنانے یا ختم کرنے کی کوئی صورت نہیں۔', zh: '份额总数固定：合约无法增发或销毁份额。' },
} satisfies Record<string, Row>;

export type ContractViewLabelKey = keyof typeof CONTRACT_VIEW_LABELS;

const known = (language: string | undefined): NavLanguage => LANGS.find((l) => l === language) ?? 'en';

export function cv(key: ContractViewLabelKey, language: string | undefined, vars: Record<string, string | number> = {}): string {
  let text = (CONTRACT_VIEW_LABELS[key] as Row)[known(language)];
  for (const [name, value] of Object.entries(vars)) text = text.split(`{${name}}`).join(String(value));
  return text;
}

const KIND_PARTY_LABELS: Record<ContractKind, Row> = {
  sale: { en: 'Buyer', ar: 'المشتري', fr: 'Acheteur', es: 'Comprador', pt: 'Comprador', ur: 'خریدار', zh: '买方' },
  invest: { en: 'Investor', ar: 'المستثمر', fr: 'Investisseur', es: 'Inversor', pt: 'Investidor', ur: 'سرمایہ کار', zh: '投资者' },
  rent: { en: 'Tenant', ar: 'المستأجر', fr: 'Locataire', es: 'Inquilino', pt: 'Inquilino', ur: 'کرایہ دار', zh: '租户' },
  hotel: { en: 'Guest', ar: 'الضيف', fr: 'Client', es: 'Huésped', pt: 'Hóspede', ur: 'مہمان', zh: '住客' },
};

const KIND_TITLE_LABELS: Record<ContractKind, Row> = {
  sale: { en: 'RE Global — Property Sale Contract', ar: 'RE Global — عقد بيع عقار', fr: 'RE Global — Contrat de vente immobilière', es: 'RE Global — Contrato de compraventa de inmueble', pt: 'RE Global — Contrato de compra e venda de imóvel', ur: 'RE Global — جائیداد کی فروخت کا معاہدہ', zh: 'RE Global — 房产买卖合同' },
  invest: { en: 'RE Global — Property Investment Contract', ar: 'RE Global — عقد استثمار عقاري', fr: 'RE Global — Contrat d’investissement immobilier', es: 'RE Global — Contrato de inversión inmobiliaria', pt: 'RE Global — Contrato de investimento imobiliário', ur: 'RE Global — جائیداد میں سرمایہ کاری کا معاہدہ', zh: 'RE Global — 房产投资合同' },
  rent: { en: 'RE Global — Property Rental Contract', ar: 'RE Global — عقد إيجار عقار', fr: 'RE Global — Contrat de location immobilière', es: 'RE Global — Contrato de alquiler de inmueble', pt: 'RE Global — Contrato de arrendamento de imóvel', ur: 'RE Global — جائیداد کے کرائے کا معاہدہ', zh: 'RE Global — 房产租赁合同' },
  hotel: { en: 'RE Global — Hotel Stay Contract', ar: 'RE Global — عقد إقامة فندقية', fr: 'RE Global — Contrat de séjour hôtelier', es: 'RE Global — Contrato de estancia hotelera', pt: 'RE Global — Contrato de estadia em hotel', ur: 'RE Global — ہوٹل میں قیام کا معاہدہ', zh: 'RE Global — 酒店住宿合同' },
};

export function kindPartyLabel(kind: ContractKind, language: string | undefined): string {
  return KIND_PARTY_LABELS[kind][known(language)];
}
export function kindTitleLabel(kind: ContractKind, language: string | undefined): string {
  return KIND_TITLE_LABELS[kind][known(language)];
}
/** The contract's status word in the reader's language (the raw word when it is not one we know). */
export function contractStatusLabel(status: string, language: string | undefined): string {
  const labels = CONTRACTS_I18N[known(language)].statusLabels as Record<string, string>;
  return Object.prototype.hasOwnProperty.call(labels, status) ? labels[status] : status;
}
