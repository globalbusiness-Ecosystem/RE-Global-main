// Names of the unit types of a building project, in the seven site languages. Pure.
import type { NavLanguage } from './nav-i18n';

export type Row = Record<NavLanguage, string>;
export const r = (en: string, ar: string, fr: string, es: string, pt: string, ur: string, zh: string): Row => ({ en, ar, fr, es, pt, ur, zh });

export const UNIT_TYPES = ['commercial', 'entertainment', 'office', 'residential', 'hospitality', 'clinic', 'parking', 'storage', 'other'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

export const UNIT_TYPE_NAMES: Record<UnitType, Row> = {
  residential: r('Residential unit', 'وحدة سكنية', 'Logement', 'Vivienda', 'Unidade residencial', 'رہائشی یونٹ', '住宅单元'),
  commercial: r('Commercial unit', 'وحدة تجارية', 'Local commercial', 'Local comercial', 'Unidade comercial', 'تجارتی یونٹ', '商业单元'),
  clinic: r('Clinic', 'عيادة', 'Cabinet médical', 'Consultorio', 'Clínica', 'کلینک', '诊所'),
  office: r('Office', 'مكتب', 'Bureau', 'Oficina', 'Escritório', 'دفتر', '办公室'),
  parking: r('Parking space', 'موقف سيارة', 'Place de parking', 'Plaza de aparcamiento', 'Vaga de garagem', 'پارکنگ کی جگہ', '停车位'),
  storage: r('Storage room', 'مخزن', 'Local de stockage', 'Trastero', 'Arrecadação', 'اسٹور روم', '储藏室'),
  entertainment: r('Entertainment unit', 'وحدة ترفيهية', 'Espace de loisirs', 'Local de ocio', 'Espaço de lazer', 'تفریحی یونٹ', '娱乐单元'),
  hospitality: r('Hotel suite', 'وحدة فندقية', 'Unité hôtelière', 'Unidad hotelera', 'Unidade hoteleira', 'ہوٹل یونٹ', '酒店单元'),
  other: r('Other unit', 'وحدة أخرى', 'Autre lot', 'Otra unidad', 'Outra unidade', 'دیگر یونٹ', '其他单元'),
};

export const UNIT_TYPE_ICONS: Record<UnitType, string> = {
  commercial: '🏬', entertainment: '🎬', office: '🏢', residential: '🏠', hospitality: '🏨', clinic: '🏥', parking: '🅿️', storage: '📦', other: '🔹',
};

/** What a unit is inside its type. Optional; each belongs to one type only. */
export const UNIT_SUBTYPES = {
  shop: { type: 'commercial', icon: '🛍️', name: r('Shop', 'محل', 'Boutique', 'Tienda', 'Loja', 'دکان', '商铺') },
  showroom: { type: 'commercial', icon: '🚘', name: r('Showroom', 'معرض', 'Salle d’exposition', 'Sala de exposición', 'Showroom', 'شو روم', '展厅') },
  kiosk: { type: 'commercial', icon: '🏪', name: r('Kiosk', 'كشك', 'Kiosque', 'Quiosco', 'Quiosque', 'کیوسک', '售货亭') },
  hypermarket: { type: 'commercial', icon: '🛒', name: r('Hypermarket', 'هايبر ماركت', 'Hypermarché', 'Hipermercado', 'Hipermercado', 'ہائپر مارکیٹ', '大型超市') },
  restaurant: { type: 'entertainment', icon: '🍽️', name: r('Restaurant', 'مطعم', 'Restaurant', 'Restaurante', 'Restaurante', 'ریسٹورنٹ', '餐厅') },
  cafe: { type: 'entertainment', icon: '☕', name: r('Café', 'كافيه', 'Café', 'Cafetería', 'Café', 'کیفے', '咖啡馆') },
  cinema: { type: 'entertainment', icon: '🎬', name: r('Cinema', 'سينما', 'Cinéma', 'Cine', 'Cinema', 'سنیما', '电影院') },
  amusement: { type: 'entertainment', icon: '🎡', name: r('Amusement area', 'ملاهي', 'Parc d’attractions', 'Zona de atracciones', 'Parque de diversões', 'تفریحی پارک', '游乐场') },
  office: { type: 'office', icon: '💼', name: r('Office', 'مكتب', 'Bureau', 'Oficina', 'Escritório', 'دفتر', '办公室') },
  coworking: { type: 'office', icon: '🧑‍💻', name: r('Co-working space', 'مساحة عمل مشتركة', 'Espace de coworking', 'Espacio de coworking', 'Espaço de coworking', 'کو ورکنگ اسپیس', '联合办公') },
  apartment: { type: 'residential', icon: '🏠', name: r('Apartment', 'شقة', 'Appartement', 'Apartamento', 'Apartamento', 'اپارٹمنٹ', '公寓') },
  studio: { type: 'residential', icon: '🛏️', name: r('Studio', 'ستوديو', 'Studio', 'Estudio', 'Estúdio', 'اسٹوڈیو', '开间') },
  duplex: { type: 'residential', icon: '🏘️', name: r('Duplex', 'دوبلكس', 'Duplex', 'Dúplex', 'Duplex', 'ڈوپلیکس', '复式') },
  penthouse: { type: 'residential', icon: '🌇', name: r('Penthouse', 'بنتهاوس', 'Penthouse', 'Ático', 'Cobertura', 'پینٹ ہاؤس', '顶层公寓') },
  hotel_suite: { type: 'hospitality', icon: '🛎️', name: r('Hotel suite', 'جناح فندقي', 'Suite d’hôtel', 'Suite de hotel', 'Suíte de hotel', 'ہوٹل سویٹ', '酒店套房') },
  hotel_room: { type: 'hospitality', icon: '🛏️', name: r('Hotel room', 'غرفة فندقية', 'Chambre d’hôtel', 'Habitación de hotel', 'Quarto de hotel', 'ہوٹل کمرہ', '酒店客房') },
  clinic: { type: 'clinic', icon: '🩺', name: r('Clinic', 'عيادة', 'Cabinet médical', 'Consultorio', 'Consultório', 'کلینک', '诊所') },
  medical_center: { type: 'clinic', icon: '🏥', name: r('Medical centre', 'مركز صحي', 'Centre médical', 'Centro médico', 'Centro médico', 'طبی مرکز', '医疗中心') },
  pharmacy: { type: 'clinic', icon: '💊', name: r('Pharmacy', 'صيدلية', 'Pharmacie', 'Farmacia', 'Farmácia', 'فارمیسی', '药房') },
} as const satisfies Record<string, { type: UnitType; icon: string; name: Row }>;
export type UnitSubtype = keyof typeof UNIT_SUBTYPES;
export const isSubtypeOf = (v: unknown, type: UnitType): v is UnitSubtype => typeof v === 'string' && Object.hasOwn(UNIT_SUBTYPES, v) && UNIT_SUBTYPES[v as UnitSubtype].type === type;

export const unitIcon = (type: UnitType, subtype?: string) => (isSubtypeOf(subtype, type) ? UNIT_SUBTYPES[subtype].icon : UNIT_TYPE_ICONS[type]);
export const unitKindName = (type: UnitType, subtype: string | undefined, lang: NavLanguage) => (isSubtypeOf(subtype, type) ? UNIT_SUBTYPES[subtype].name : UNIT_TYPE_NAMES[type])[lang];

/** Ready-made buildings of a mixed-use project, named in every language so nothing has to be typed. */
export const BUILDING_PRESETS: { code: string; use: UnitType; name: Row }[] = [
  { code: 'RES', use: 'residential', name: r('Residential tower', 'البرج السكني', 'Tour résidentielle', 'Torre residencial', 'Torre residencial', 'رہائشی ٹاور', '住宅楼') },
  { code: 'MALL', use: 'commercial', name: r('Shopping mall', 'المول التجاري', 'Centre commercial', 'Centro comercial', 'Shopping center', 'شاپنگ مال', '购物中心') },
  { code: 'FUN', use: 'entertainment', name: r('Entertainment wing', 'الجناح الترفيهي', 'Aile de loisirs', 'Ala de ocio', 'Ala de lazer', 'تفریحی ونگ', '娱乐区') },
  { code: 'ADM', use: 'office', name: r('Office building', 'المبنى الإداري', 'Immeuble de bureaux', 'Edificio de oficinas', 'Edifício de escritórios', 'دفتری عمارت', '写字楼') },
  { code: 'HTL', use: 'hospitality', name: r('Hotel tower', 'البرج الفندقي', 'Tour hôtelière', 'Torre hotelera', 'Torre hoteleira', 'ہوٹل ٹاور', '酒店楼') },
  { code: 'MED', use: 'clinic', name: r('Medical centre', 'المركز الطبي', 'Centre médical', 'Centro médico', 'Centro médico', 'طبی مرکز', '医疗中心') },
  { code: 'PRK', use: 'parking', name: r('Parking building', 'مبنى المواقف', 'Parking à étages', 'Edificio de aparcamiento', 'Edifício-garagem', 'پارکنگ عمارت', '停车楼') },
];
