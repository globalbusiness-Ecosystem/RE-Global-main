import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { unstable_cache } from 'next/cache';
import { getPublicProject } from '@/lib/project-page-server';
import { parseUnitFilter, unitStats } from '@/lib/project-page';
import { PAGE_TEXT, STATE_NAMES } from '@/lib/project-page-labels';
import { UNIT_TYPE_ICONS, UNIT_TYPE_NAMES } from '@/lib/project-units-labels';
import { COUNTRIES } from '@/lib/legal-profiles';
import { formatNumber } from '@/lib/format';
import { osmLink } from '@/lib/geocode';
import { ProjectExplorer } from '@/components/project-explorer';
import { ListingExtras } from '@/components/listing-extras';
import { SEO_I18N, countryName, isRtl, seoAlternates, seoLang } from '@/lib/seo-i18n';
import { SeoLangSwitch } from '@/components/seo-lang-switch';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// A building can have hundreds of units: they are read at most once a minute, not on every view.
const load = unstable_cache(getPublicProject, ['public-project'], { revalidate: 60 });

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  const lang = seoLang((await searchParams).lang);
  const p = await load(id);
  if (!p) return { title: PAGE_TEXT.notFound[lang], robots: { index: false } };
  const description = (p.translations[lang]?.description || p.description).replace(/\s+/g, ' ').slice(0, 300);
  return {
    title: `${p.name[lang]} | RE`,
    description,
    alternates: { canonical: `/projects/${id}`, languages: seoAlternates(`/projects/${id}`) },
    openGraph: { title: p.name[lang], description, type: 'website', url: `/projects/${id}`, ...(p.images[0] ? { images: [p.images[0]] } : {}) },
  };
}

export default async function ProjectPublicPage({ params, searchParams }: Props) {
  const { id } = await params;
  const q = await searchParams;
  const lang = seoLang(q.lang);
  const p = await load(id);
  if (!p) notFound();
  const filter = parseUnitFilter(q, p.units);
  const stats = unitStats(p.units);
  const own = p.translations[lang];
  const description = own?.description || p.description;
  const country = COUNTRIES[p.country] ? countryName(p.country, lang, COUNTRIES[p.country].en) : '';
  const place = [own?.location || [p.address, p.city].filter(Boolean).join(isRtl(lang) ? '، ' : ', '), country].filter(Boolean).join(isRtl(lang) ? '، ' : ', ');
  const map = p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : null;
  const tile = (label: string, value: string) => (
    <div key={label} className="rounded-xl border border-border bg-card p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-bold text-accent">{value}</dd>
    </div>
  );

  return (
    <main dir={isRtl(lang) ? 'rtl' : 'ltr'} lang={lang} className="min-h-screen bg-background text-foreground">
      <div className="max-w-3xl mx-auto px-6 py-12 space-y-5">
        {p.images[0] && <img src={p.images[0]} alt={p.name[lang]} className="w-full rounded-xl object-cover max-h-96" />}
        {p.featured && <span className="inline-block rounded bg-accent px-2 py-0.5 text-xs font-bold text-black">{PAGE_TEXT.featured[lang]}</span>}
        <h1 className="text-3xl font-bold">{p.name[lang]}</h1>
        {p.company && <p className="text-sm text-muted-foreground">{p.company}</p>}
        {place && <p>{place}</p>}

        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {tile(PAGE_TEXT.total[lang], formatNumber(stats.total, lang))}
          {tile(STATE_NAMES.available[lang], formatNumber(stats.available, lang))}
          {tile(STATE_NAMES.reserved[lang], formatNumber(stats.reserved, lang))}
          {tile(STATE_NAMES.sold[lang], formatNumber(stats.sold, lang))}
          {tile(PAGE_TEXT.progress[lang], `${formatNumber(p.progress, lang)}%`)}
        </dl>
        <p className="flex flex-wrap gap-2 text-xs">
          {stats.types.map((x) => <span key={x.type} className="rounded-full border border-accent/30 px-3 py-1"><span aria-hidden>{UNIT_TYPE_ICONS[x.type]} </span>{UNIT_TYPE_NAMES[x.type][lang]}: {formatNumber(x.n, lang)}</span>)}
        </p>

        {description && <p className="whitespace-pre-line" dir="auto">{description}</p>}
        {p.images.length > 1 && (
          <div className="flex gap-2 overflow-x-auto">
            {p.images.slice(1).map((u) => <img key={u} loading="lazy" src={u} alt="" className="h-28 w-40 shrink-0 rounded-lg object-cover" />)}
          </div>
        )}
        <ListingExtras info={{ amenities: p.amenities, shariah: p.shariah, videoUrl: p.videoUrl, brochureUrl: p.brochureUrl, installments: p.installments }} language={lang} />
        {p.vrUrl && (
          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-accent">{PAGE_TEXT.tour[lang]}</h2>
            <iframe src={`https://pannellum.org/api/viewer/?panorama=${encodeURIComponent(p.vrUrl)}&autoLoad=true`} title={PAGE_TEXT.tour[lang]} className="h-64 w-full rounded-xl" style={{ border: 0 }} allowFullScreen loading="lazy" />
          </section>
        )}
        {map && (
          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-accent">{PAGE_TEXT.location[lang]}</h2>
            <iframe
              src={`https://www.openstreetmap.org/export/embed.html?bbox=${map.lng - 0.01},${map.lat - 0.01},${map.lng + 0.01},${map.lat + 0.01}&layer=mapnik&marker=${map.lat},${map.lng}`}
              title={PAGE_TEXT.location[lang]} className="h-64 w-full rounded-xl" style={{ border: 0 }} loading="lazy"
            />
            <a href={osmLink(map.lat, map.lng) as string} target="_blank" rel="noopener noreferrer" className="text-sm underline">{SEO_I18N[lang].viewOnMap}</a>
          </section>
        )}

        <h2 className="text-2xl font-bold">{PAGE_TEXT.units[lang]}</h2>
        <ProjectExplorer units={p.units} buildings={p.buildings} customFloors={p.customFloors} initial={filter} lang={lang} />
        <p><Link href="/" className="underline">{SEO_I18N[lang].openApp}</Link></p>
        <SeoLangSwitch path={`/projects/${id}`} current={lang} />
      </div>
    </main>
  );
}
