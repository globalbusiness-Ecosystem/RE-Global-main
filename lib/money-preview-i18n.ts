import type { NavLanguage } from './nav-i18n';

// The "payment methods and fees" note a visitor sees on a listing, only while the platform is in a real-money mode.
export interface PreviewStrings {
  title: string; methods: string; noFee: string; fee: string; note: string;
  payer_buyer: string; payer_seller: string; payer_split: string;
  rail_pi: string; rail_card: string; rail_bank: string; rail_wallet: string;
}

export const PREVIEW_I18N: Record<NavLanguage, PreviewStrings> = {
  en: {
    title: 'Payment methods and fees', methods: 'Available here: {methods}', noFee: 'No service fee.', fee: 'Service fee {pct}%, paid by the {payer}.',
    note: 'An estimate. The final amount is shown before you pay.', payer_buyer: 'buyer', payer_seller: 'seller', payer_split: 'buyer and seller equally',
    rail_pi: 'Pi', rail_card: 'Card', rail_bank: 'Bank transfer', rail_wallet: 'Wallet',
  },
  ar: {
    title: 'طرق الدفع والرسوم', methods: 'المتاح هنا: {methods}', noFee: 'مفيش رسوم خدمة.', fee: 'رسوم الخدمة {pct}% وبيدفعها {payer}.',
    note: 'تقدير. المبلغ النهائي بيظهرلك قبل ما تدفع.', payer_buyer: 'المشتري', payer_seller: 'البائع', payer_split: 'المشتري والبائع مناصفة',
    rail_pi: 'Pi', rail_card: 'بطاقة', rail_bank: 'تحويل بنكي', rail_wallet: 'محفظة',
  },
  fr: {
    title: 'Moyens de paiement et frais', methods: 'Disponible ici : {methods}', noFee: 'Aucuns frais de service.', fee: 'Frais de service de {pct} %, payés par {payer}.',
    note: 'Estimation. Le montant final est affiché avant le paiement.', payer_buyer: "l'acheteur", payer_seller: 'le vendeur', payer_split: "l'acheteur et le vendeur à parts égales",
    rail_pi: 'Pi', rail_card: 'Carte', rail_bank: 'Virement bancaire', rail_wallet: 'Portefeuille',
  },
  es: {
    title: 'Métodos de pago y comisiones', methods: 'Disponible aquí: {methods}', noFee: 'Sin comisión de servicio.', fee: 'Comisión de servicio del {pct} %, a cargo de {payer}.',
    note: 'Es una estimación. El importe final se muestra antes de pagar.', payer_buyer: 'el comprador', payer_seller: 'el vendedor', payer_split: 'el comprador y el vendedor a partes iguales',
    rail_pi: 'Pi', rail_card: 'Tarjeta', rail_bank: 'Transferencia bancaria', rail_wallet: 'Monedero',
  },
  pt: {
    title: 'Formas de pagamento e taxas', methods: 'Disponível aqui: {methods}', noFee: 'Sem taxa de serviço.', fee: 'Taxa de serviço de {pct}%, paga por {payer}.',
    note: 'Uma estimativa. O valor final é mostrado antes de pagar.', payer_buyer: 'o comprador', payer_seller: 'o vendedor', payer_split: 'o comprador e o vendedor em partes iguais',
    rail_pi: 'Pi', rail_card: 'Cartão', rail_bank: 'Transferência bancária', rail_wallet: 'Carteira',
  },
  ur: {
    title: 'ادائیگی کے طریقے اور فیس', methods: 'یہاں دستیاب: {methods}', noFee: 'کوئی سروس فیس نہیں۔', fee: 'سروس فیس {pct}%، جو {payer} ادا کرے گا۔',
    note: 'صرف اندازہ ہے۔ ادائیگی سے پہلے حتمی رقم دکھائی جاتی ہے۔', payer_buyer: 'خریدار', payer_seller: 'بیچنے والا', payer_split: 'خریدار اور بیچنے والا برابر',
    rail_pi: 'Pi', rail_card: 'کارڈ', rail_bank: 'بینک ٹرانسفر', rail_wallet: 'والیٹ',
  },
  zh: {
    title: '付款方式和费用', methods: '此处可用：{methods}', noFee: '无服务费。', fee: '服务费 {pct}%，由{payer}支付。',
    note: '仅为估算。付款前会显示最终金额。', payer_buyer: '买方', payer_seller: '卖方', payer_split: '买卖双方平摊',
    rail_pi: 'Pi', rail_card: '银行卡', rail_bank: '银行转账', rail_wallet: '钱包',
  },
};
