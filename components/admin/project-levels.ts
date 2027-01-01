// The project as the admin edits it (numbers as typed text), and the floors that text describes.
import { floorsOf, MAX_BASEMENTS, MAX_FLOORS, type Floor, type Tally } from '@/lib/project-structure';
import type { Row, UnitType } from '@/lib/project-units-labels';

export type CustomDraft = { code: string; name: Partial<Row>; above: string };
export type LevelsDraft = { floors: string; basements: string; mezzanine: boolean; customFloors: CustomDraft[] };
export type BuildingDraft = LevelsDraft & { code: string; name: Partial<Row>; use: UnitType | 'mixed' };
export type CapacityDraft = { building: string; floor: string; type: UnitType; count: string };

export type AdminProject = {
  id: string; shortCode: string; name: Row; country: string; city: string; address: string; description: string; images: string[];
  floors: number; basements: number; mezzanine: boolean; customFloors: { code: string; name: Row; above: number }[];
  buildings: { code: string; name: Row; use: UnitType | 'mixed'; floors: number; basements: number; mezzanine: boolean; customFloors: { code: string; name: Row; above: number }[] }[];
  capacity: { building: string; floor: string; type: UnitType; count: number }[];
  translations: Record<string, { location?: string; description?: string }>; lat: number | null; lng: number | null;
  videoUrl: string; vrUrl: string; brochureUrl: string; contractUrl: string; customUrl: string;
  amenities: Record<string, boolean>; shariah: boolean; featured: boolean; progress: number;
  stay: { checkInTime?: string; checkOutTime?: string; maxGuests?: number; minNights?: number; maxNights?: number };
  installments: { label: string; downPct: number; months: number; extraPct: number }[];
  owner: string; status: string; units: number; visible: number; sold: number; tally: Tally[];
};

const within = (v: string, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v)) || 0));

export function draftFloors(l: LevelsDraft): Floor[] {
  return floorsOf({
    floors: within(l.floors, MAX_FLOORS), basements: within(l.basements, MAX_BASEMENTS), mezzanine: l.mezzanine,
    customFloors: l.customFloors.filter((c) => c.code).map((c) => ({ code: c.code.toUpperCase(), name: c.name as Row, above: Number(c.above) || 0 })),
  });
}
