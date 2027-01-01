// Names of the unit types of a building project, in the seven site languages. Pure.
import type { NavLanguage } from './nav-i18n';

export type Row = Record<NavLanguage, string>;
export const r = (en: string, ar: string, fr: string, es: string, pt: string, ur: string, zh: string): Row => ({ en, ar, fr, es, pt, ur, zh });

export const UNIT_TYPES = ['residential', 'commercial', 'clinic', 'office', 'parking', 'storage', 'other'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

export const UNIT_TYPE_NAMES: Record<UnitType, Row> = {
  residential: r('Residential unit', 'وحدة سكنية', 'Logement', 'Vivienda', 'Unidade residencial', 'رہائشی یونٹ', '住宅单元'),
  commercial: r('Commercial unit', 'وحدة تجارية', 'Local commercial', 'Local comercial', 'Unidade comercial', 'تجارتی یونٹ', '商业单元'),
  clinic: r('Clinic', 'عيادة', 'Cabinet médical', 'Consultorio', 'Clínica', 'کلینک', '诊所'),
  office: r('Office', 'مكتب', 'Bureau', 'Oficina', 'Escritório', 'دفتر', '办公室'),
  parking: r('Parking space', 'موقف سيارة', 'Place de parking', 'Plaza de aparcamiento', 'Vaga de garagem', 'پارکنگ کی جگہ', '停车位'),
  storage: r('Storage room', 'مخزن', 'Local de stockage', 'Trastero', 'Arrecadação', 'اسٹور روم', '储藏室'),
  other: r('Other unit', 'وحدة أخرى', 'Autre lot', 'Otra unidad', 'Outra unidade', 'دیگر یونٹ', '其他单元'),
};
