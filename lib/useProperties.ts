import { useState, useEffect } from 'react';
import { collection, getDocs, query, orderBy } from 'firebase/firestore';
import { db } from './firebase';

export interface Property {
  id: string;
  title: string;
  titleAr?: string;
  price: number;
  currency?: string;
  location: string;
  locationAr?: string;
  type: string;
  bedrooms?: number;
  bathrooms?: number;
  area?: number;
  image?: string;
  images?: string[];
  description?: string;
  descriptionAr?: string;
  featured?: boolean;
  lat?: number;
  lng?: number;
  vrUrl?: string;
  contractUrl?: string;
  translations?: Record<string, { title?: string; location?: string; description?: string }>;
  createdAt?: any;
  hidden?: boolean;
  payAmountPi?: number;
  status?: string;
  country?: string;
  totalShares?: number;
  sharesSold?: number;
  checkInTime?: string;
  checkOutTime?: string;
  maxGuests?: number;
  minNights?: number;
  maxNights?: number;
  amenities?: Record<string, boolean>;
  shariah?: boolean;
  videoUrl?: string;
  brochureUrl?: string;
  customUrl?: string;
  installments?: { label: string; downPct: number; months: number; extraPct: number }[];
}

export function useProperties() {
  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchProperties() {
      try {
        const q = query(
          collection(db, 'properties'),
          orderBy('createdAt', 'desc')
        );
        const snapshot = await getDocs(q);
        const data = snapshot.docs.filter(doc => doc.data().hidden !== true).map(doc => {
          const raw = doc.data();
          return {
            id: doc.id,
            ...raw,
            price: Number(raw.price) || 0,
            bedrooms: raw.bedrooms !== undefined ? Number(raw.bedrooms) || 0 : undefined,
            bathrooms: raw.bathrooms !== undefined ? Number(raw.bathrooms) || 0 : undefined,
            area: raw.area !== undefined ? Number(raw.area) || 0 : undefined,
            payAmountPi: raw.payAmountPi !== undefined ? Number(raw.payAmountPi) || undefined : undefined,
            lat: raw.lat !== undefined ? Number(raw.lat) : undefined,
            lng: raw.lng !== undefined ? Number(raw.lng) : undefined,
          };
        }) as Property[];
        setProperties(data);
      } catch (err) {
        console.error(err);
        setError('Failed to load properties');
      } finally {
        setLoading(false);
      }
    }
    fetchProperties();
  }, []);

  return { properties, loading, error };
}
export function getLocalizedTitle(property: Property, language: string): string {
  if (language === 'ar' && property.titleAr) return property.titleAr;
  return property.title;
}

export function getLocalizedLocation(property: Property, language: string): string {
  if (language === 'ar' && property.locationAr) return property.locationAr;
  return property.location;
}

type PropText = { title?: string; location?: string; description?: string };
function pick(p: Property, lang: string, key: keyof PropText, base?: string, ar?: string): string {
  const t = (p.translations?.[lang] as PropText | undefined)?.[key];
  if (t) return t;
  if (lang === 'ar' && ar) return ar;
  return base ?? '';
}
export function pTitle(p: Property, lang: string): string {
  return pick(p, lang, 'title', p.title, p.titleAr);
}
export function pLocation(p: Property, lang: string): string {
  return pick(p, lang, 'location', p.location, p.locationAr);
}
export function pDesc(p: Property, lang: string): string {
  return pick(p, lang, 'description', p.description, p.descriptionAr);
}

const CONTRACT_DOC_LABEL: Record<string, string> = {
  en: 'Download contract (PDF)',
  ar: 'تحميل العقد (PDF)',
  fr: 'Télécharger le contrat (PDF)',
  es: 'Descargar contrato (PDF)',
  pt: 'Baixar contrato (PDF)',
  ur: 'معاہدہ ڈاؤن لوڈ کریں (PDF)',
  zh: '下载合同 (PDF)',
};
export function contractDocLabel(lang: string): string {
  return CONTRACT_DOC_LABEL[lang] ?? CONTRACT_DOC_LABEL.en;
}
