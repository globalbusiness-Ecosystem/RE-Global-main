import type { NavLanguage } from './nav-i18n';

type Row = Record<NavLanguage, string>;
const r = (en: string, ar: string, fr: string, es: string, pt: string, ur: string, zh: string): Row => ({ en, ar, fr, es, pt, ur, zh });

// Extra facts of a listing or a partner project: shown in the detail windows, and used as the choices in the partner form.
export const EXTRAS_TEXT = {
  am_pool: r('Pool', 'مسبح', 'Piscine', 'Piscina', 'Piscina', 'سوئمنگ پول', '泳池'),
  am_gym: r('Gym', 'جيم', 'Salle de sport', 'Gimnasio', 'Academia', 'جم', '健身房'),
  am_parking: r('Parking', 'موقف سيارات', 'Parking', 'Aparcamiento', 'Estacionamento', 'پارکنگ', '停车位'),
  am_security: r('Security', 'أمن وحراسة', 'Sécurité', 'Seguridad', 'Segurança', 'سیکیورٹی', '安保'),
  am_ac: r('Central air conditioning', 'تكييف مركزي', 'Climatisation centrale', 'Aire acondicionado central', 'Ar-condicionado central', 'مرکزی ایئر کنڈیشنگ', '中央空调'),
  am_elevator: r('Elevators', 'مصاعد', 'Ascenseurs', 'Ascensores', 'Elevadores', 'لفٹ', '电梯'),
  shariah: r('Shari’ah-aligned', 'متوافق مع الشريعة الإسلامية', 'Conforme à la charia', 'Conforme a la sharía', 'Em conformidade com a sharia', 'شریعت کے مطابق', '符合伊斯兰教法'),
  brochure: r('Download brochure (PDF)', 'تحميل الكتالوج (PDF)', 'Télécharger la brochure (PDF)', 'Descargar catálogo (PDF)', 'Baixar catálogo (PDF)', 'بروشر ڈاؤن لوڈ کریں (PDF)', '下载楼书 (PDF)'),
  website: r('Property website', 'موقع العقار على الإنترنت', 'Site du bien', 'Sitio web de la propiedad', 'Site do imóvel', 'پراپرٹی کی ویب سائٹ', '房产网站'),
  plans: r('Instalment plans', 'خطط التقسيط', 'Plans de paiement', 'Planes de pago', 'Planos de parcelamento', 'قسطوں کے پلان', '分期方案'),
  planLine: r('{down}% down, then {months} months (+{extra}%)', 'مقدم {down}% ثم {months} شهر (+{extra}%)', '{down} % d’apport puis {months} mois (+{extra} %)', '{down} % inicial y {months} meses (+{extra} %)', '{down}% de entrada e {months} meses (+{extra}%)', '{down}% ڈاؤن پھر {months} مہینے (+{extra}%)', '首付{down}%，分{months}个月（+{extra}%）'),
  video: r('Video', 'الفيديو', 'Vidéo', 'Vídeo', 'Vídeo', 'ویڈیو', '视频'),
  photos: r('More photos', 'صور أخرى', 'Plus de photos', 'Más fotos', 'Mais fotos', 'مزید تصاویر', '更多照片'),
  features: r('Features and services', 'المميزات والخدمات', 'Équipements et services', 'Características y servicios', 'Comodidades e serviços', 'سہولیات اور خدمات', '配套与服务'),
  baths: r('{n} bathrooms', '{n} حمام', '{n} salles de bain', '{n} baños', '{n} banheiros', '{n} باتھ روم', '{n} 间浴室'),
  beds: r('{n} bedrooms', '{n} غرف', '{n} chambres', '{n} habitaciones', '{n} quartos', '{n} بیڈ روم', '{n} 间卧室'),
  construction: r('Under construction', 'تحت الإنشاء', 'En construction', 'En construcción', 'Em construção', 'زیر تعمیر', '在建'),
};

export const ex = (key: keyof typeof EXTRAS_TEXT, lang: string): string => EXTRAS_TEXT[key][lang as NavLanguage] ?? EXTRAS_TEXT[key].en;
