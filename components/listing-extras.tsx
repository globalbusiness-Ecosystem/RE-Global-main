'use client';
import { useState } from 'react';
import { AirVent, ArrowUpDown, BadgeCheck, Dumbbell, ShieldCheck, SquareParking, Waves, Bath } from 'lucide-react';
import { AMENITY_KEYS } from '@/lib/partner-projects';
import { ex } from '@/lib/listing-extras-labels';
import { embedUrl, parseVideoUrl } from '@/lib/video-embed';

export type ListingExtraFacts = {
  images?: string[]; image?: string; amenities?: Record<string, boolean>; shariah?: boolean; videoUrl?: string; brochureUrl?: string; bathrooms?: number;
  customUrl?: string; installments?: { label: string; downPct: number; months: number; extraPct: number }[];
};

const chip = 'inline-flex items-center gap-1 rounded-full border border-accent/30 px-3 py-1 text-xs';
const AMENITY_ICONS = { pool: Waves, gym: Dumbbell, parking: SquareParking, security: ShieldCheck, ac: AirVent, elevator: ArrowUpDown };

// What a listing has beyond its price and main photo. Used by every detail window, for admin and partner listings alike.
export function ListingExtras({ info, language, showBaths = false, showPhotos = true, showPlans = true }: { info: ListingExtraFacts; language: string; showBaths?: boolean; showPhotos?: boolean; showPlans?: boolean }) {
  const [shot, setShot] = useState('');
  const photos = showPhotos ? (info.images ?? []).filter((u) => u && u !== info.image) : [];
  const features = AMENITY_KEYS.filter((k) => info.amenities?.[k]).map((k) => ({ Icon: AMENITY_ICONS[k], text: ex(`am_${k}`, language) }));
  if (info.shariah) features.push({ Icon: BadgeCheck, text: ex('shariah', language) });
  if (showBaths && info.bathrooms) features.push({ Icon: Bath, text: ex('baths', language).replace('{n}', String(info.bathrooms)) });
  const video = parseVideoUrl(info.videoUrl);
  const brochure = /^https:\/\//.test(info.brochureUrl ?? '') ? info.brochureUrl : '';
  const website = /^https:\/\//.test(info.customUrl ?? '') ? info.customUrl : '';
  const plans = showPlans ? info.installments ?? [] : [];
  if (!photos.length && !features.length && !video && !brochure && !website && !plans.length) return null;

  return (
    <div className="space-y-3">
      {photos.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-accent">{ex('photos', language)}</p>
          {shot && <img src={shot} alt="" className="mb-2 max-h-72 w-full rounded-xl object-contain" />}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {photos.map((u, i) => (
              <button key={u + i} type="button" onClick={() => setShot(shot === u ? '' : u)} aria-pressed={shot === u} aria-label={`${ex('photos', language)} ${i + 1}`} className="h-16 w-24 shrink-0 overflow-hidden rounded-md border border-accent/20">
                <img src={u} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
      {features.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-accent">{ex('features', language)}</p>
          <div className="flex flex-wrap gap-2">{features.map(({ Icon, text }) => <span key={text} className={chip}><Icon aria-hidden className="h-3.5 w-3.5" />{text}</span>)}</div>
        </div>
      )}
      {plans.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-accent">{ex('plans', language)}</p>
          <ul className="space-y-1 text-xs">
            {plans.map((p, i) => <li key={i} dir="auto">{p.label ? `${p.label}: ` : ''}{ex('planLine', language).replace('{down}', String(p.downPct)).replace('{months}', String(p.months)).replace('{extra}', String(p.extraPct))}</li>)}
          </ul>
        </div>
      )}
      {website && <a href={website} target="_blank" rel="noopener noreferrer" className="block text-xs font-semibold text-accent underline">🔗 {ex('website', language)}</a>}
      {video && (
        <div>
          <p className="mb-1 text-xs font-semibold text-accent">{ex('video', language)}</p>
          {video.type === 'file'
            ? <video src={video.url} controls preload="metadata" className="w-full rounded-xl" />
            : <iframe src={(embedUrl(video) ?? '').replace('&autoplay=1', '').replace('?autoplay=1', '')} title={ex('video', language)} className="aspect-video w-full rounded-xl" style={{ border: 0 }} allow="encrypted-media; picture-in-picture" allowFullScreen loading="lazy" />}
        </div>
      )}
      {brochure && <a href={brochure} target="_blank" rel="noopener noreferrer" className="inline-block text-xs font-semibold text-accent underline">📄 {ex('brochure', language)}</a>}
    </div>
  );
}
