import type { NavLanguage } from './nav-i18n';

// The words of the deal section on the public page of a smart contract, in the 7 languages of the app.
type Row = Record<NavLanguage, string>;
const LANGS: NavLanguage[] = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'];

export const CHAIN_DEAL_LABELS = {
  dealSection: { en: 'The deal on the network', ar: 'الصفقة على الشبكة', fr: "L'opération sur le réseau", es: 'La operación en la red', pt: 'A operação na rede', ur: 'نیٹ ورک پر ڈیل', zh: '链上交易' },
  dealState: { en: 'Deal status', ar: 'حالة الصفقة', fr: "Statut de l'opération", es: 'Estado de la operación', pt: 'Estado da operação', ur: 'ڈیل کی حیثیت', zh: '交易状态' },
  dealPrice: { en: 'Amount', ar: 'المبلغ', fr: 'Montant', es: 'Importe', pt: 'Valor', ur: 'رقم', zh: '金额' },
  dealToken: { en: 'Token', ar: 'التوكن', fr: 'Jeton', es: 'Token', pt: 'Token', ur: 'ٹوکن', zh: '代币' },
  dealMilestones: { en: 'Stages', ar: 'المراحل', fr: 'Étapes', es: 'Etapas', pt: 'Etapas', ur: 'مراحل', zh: '阶段' },
  dealPayees: { en: 'Receives', ar: 'المستلمون', fr: 'Bénéficiaires', es: 'Beneficiarios', pt: 'Beneficiários', ur: 'وصول کنندگان', zh: '收款方' },
  dealFee: { en: 'Service fee', ar: 'رسوم الخدمة', fr: 'Frais de service', es: 'Comisión de servicio', pt: 'Taxa de serviço', ur: 'سروس فیس', zh: '服务费' },
  dealDeadline: { en: 'Deadline', ar: 'الموعد النهائي', fr: 'Échéance', es: 'Fecha límite', pt: 'Prazo', ur: 'آخری تاریخ', zh: '截止时间' },
  dealUnreadable: { en: 'The deal could not be read from the network right now. Try again in a moment.', ar: 'تعذّرت قراءة الصفقة من الشبكة الآن. جرّب مرة أخرى بعد قليل.', fr: "L'opération n'a pas pu être lue sur le réseau pour le moment. Réessayez dans un instant.", es: 'No se pudo leer la operación de la red en este momento. Inténtalo de nuevo en un momento.', pt: 'Não foi possível ler a operação na rede agora. Tente de novo daqui a pouco.', ur: 'اس وقت نیٹ ورک سے ڈیل نہیں پڑھی جا سکی۔ کچھ دیر بعد دوبارہ کوشش کریں۔', zh: '暂时无法从网络读取该交易，请稍后再试。' },
  dealMissing: { en: 'No deal with this number was found on this contract.', ar: 'لا توجد صفقة بهذا الرقم على هذا العقد.', fr: "Aucune opération portant ce numéro n'a été trouvée sur ce contrat.", es: 'No se encontró ninguna operación con este número en este contrato.', pt: 'Não foi encontrada nenhuma operação com este número neste contrato.', ur: 'اس کنٹریکٹ پر اس نمبر کی کوئی ڈیل نہیں ملی۔', zh: '在此合约上未找到该编号的交易。' },
  st_Created: { en: 'Created', ar: 'أُنشئت', fr: 'Créée', es: 'Creada', pt: 'Criada', ur: 'بنائی گئی', zh: '已创建' },
  st_Funded: { en: 'Funded (money held by the contract)', ar: 'ممولة (المال محفوظ في العقد)', fr: 'Financée (argent détenu par le contrat)', es: 'Financiada (dinero en el contrato)', pt: 'Financiada (dinheiro no contrato)', ur: 'فنڈ شدہ (رقم کنٹریکٹ میں ہے)', zh: '已注资（资金由合约持有）' },
  st_Disputed: { en: 'In dispute', ar: 'في نزاع', fr: 'En litige', es: 'En disputa', pt: 'Em disputa', ur: 'تنازع میں', zh: '争议中' },
  st_Completed: { en: 'Completed', ar: 'مكتملة', fr: 'Terminée', es: 'Completada', pt: 'Concluída', ur: 'مکمل', zh: '已完成' },
  st_Refunded: { en: 'Refunded', ar: 'مستردة', fr: 'Remboursée', es: 'Reembolsada', pt: 'Reembolsada', ur: 'واپس کی گئی', zh: '已退款' },
  st_Resolved: { en: 'Decided by the arbiters', ar: 'حسمها المحكّمون', fr: 'Tranchée par les arbitres', es: 'Resuelta por los árbitros', pt: 'Decidida pelos árbitros', ur: 'ثالثوں نے طے کی', zh: '仲裁已裁决' },
  st_Expired: { en: 'Expired', ar: 'انتهت مهلتها', fr: 'Expirée', es: 'Vencida', pt: 'Expirada', ur: 'میعاد ختم', zh: '已过期' },
  st_Cancelled: { en: 'Cancelled', ar: 'ملغاة', fr: 'Annulée', es: 'Cancelada', pt: 'Cancelada', ur: 'منسوخ', zh: '已取消' },
  ms_Open: { en: 'Open', ar: 'مفتوحة', fr: 'Ouverte', es: 'Abierta', pt: 'Aberta', ur: 'کھلی', zh: '未结' },
  ms_Released: { en: 'Paid out', ar: 'اتصرفت للمستلم', fr: 'Versée', es: 'Pagada', pt: 'Paga', ur: 'ادا کی گئی', zh: '已放款' },
  ms_Refunded: { en: 'Refunded', ar: 'مستردة', fr: 'Remboursée', es: 'Reembolsada', pt: 'Reembolsada', ur: 'واپس', zh: '已退款' },
  ms_Settled: { en: 'Settled', ar: 'مسوّاة', fr: 'Réglée', es: 'Liquidada', pt: 'Liquidada', ur: 'طے شدہ', zh: '已结算' },
} satisfies Record<string, Row>;

export type ChainDealLabelKey = keyof typeof CHAIN_DEAL_LABELS;
export const CHAIN_DEAL_LANGS = LANGS;

export function dl(key: ChainDealLabelKey, language: string | undefined): string {
  const lang = (LANGS as string[]).includes(language ?? '') ? (language as NavLanguage) : 'en';
  return (CHAIN_DEAL_LABELS[key] as Row)[lang];
}
