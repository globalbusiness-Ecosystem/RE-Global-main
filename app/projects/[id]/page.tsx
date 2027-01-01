import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { unstable_cache } from 'next/cache';
import { getPublicProject } from '@/lib/project-page-server';
import { byFloor, filterUnits, parseUnitFilter, type PublicUnit } from '@/lib/project-page';
import { PAGE_TEXT, SECTION_NAMES, STATE_NAMES } from '@/lib/project-page-labels';
import { UNIT_TYPE_NAMES } from '@/lib/project-units-labels';
import { COUNTRIES } from '@/lib/legal-profiles';
import { formatMoney, formatNumber } from '@/lib/format';
import { bookingStrings } from '@/lib/booking-i18n';
import { SEO_I18N, countryName, isRtl, langQuery, seoAlternates, seoLang, type SeoLang } from '@/lib/seo-i18n';
import { SeoLangSwitch } from '@/components/seo-lang-switch';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// A building can have hundreds of units: they are read at most once a minute, not on every view.
const load = unstable_cache(getPublicProject, ['public-project'], { revalidate: 60 });

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  const lang = seoLang((await searchParams).lang);
  const p = await load(id);
  if (!p) return { title: PAGE_TEXT.notFound[lang], robots: { index: false } };
  const description = p.description.replace(/\s+/g, ' ').slice(0, 300);
  return {
    title: `${p.name[lang]} | RE`,
    description,
    alternates: { canonical: `/projects/${id}`, languages: seoAlternates(`/projects/${id}`) },
    openGraph: { title: p.name[lang], description, type: 'website', url: `/projects/${id}`, ...(p.images[0] ? { images: [p.images[0]] } : {}) },
  };
}

const floorName = (floor: number, lang: SeoLang) =>
  floor === 0 ? PAGE_TEXT.ground[lang] : (floor < 0 ? PAGE_TEXT.basement : PAGE_TEXT.floor)[lang].replace('{n}', String(Math.abs(floor)));

function price(u: PublicUnit, lang: SeoLang) {
  const per = u.section === 'hotel' ? bookingStrings(lang).perNight : u.section === 'rent' ? bookingStrings(lang).perMonth : '';
  return formatMoney(u.price, u.currency, lang) + (per ? ` / ${per}` : '');
}

export default async function ProjectPublicPage({ params, searchParams }: Props) {
  const { id } = await params;
  const q = await searchParams;
  const lang = seoLang(q.lang);
  const p = await load(id);
  if (!p) notFound();
  const filter = parseUnitFilter(q, p.units);
  const floors = byFloor(filterUnits(p.units, filter));
  const country = COUNTRIES[p.country] ? countryName(p.country, lang, COUNTRIES[p.country].en) : '';
  const place = [p.address, p.city, country].filter(Boolean).join(isRtl(lang) ? '، ' : ', ');
  const options = <K extends 'type' | 'section' | 'state'>(key: K) => [...new Set(p.units.map((u) => u[key]).filter((v) => v !== null))] as NonNullable<PublicUnit[K]>[];
  const select = (name: 'type' | 'section' | 'state', values: string[], names: Record<string, Record<SeoLang, string>>) => (
    <label className="text-sm">
      <span className="mb-1 block text-muted-foreground">{PAGE_TEXT[name][lang]}</span>
      <select name={name} defaultValue={filter[name] ?? ''} className="rounded-lg border border-border bg-card px-3 py-2">
        <option value="">{PAGE_TEXT.all[lang]}</option>
        {values.map((v) => <option key={v} value={v}>{names[v][lang]}</option>)}
      </select>
    </label>
  );

  return (
    <main dir={isRtl(lang) ? 'rtl' : 'ltr'} lang={lang} className="min-h-screen bg-background text-foreground">
      <div className="max-w-3xl mx-auto px-6 py-12 space-y-5">
        {p.images[0] && <img src={p.images[0]} alt={p.name[lang]} className="w-full rounded-xl object-cover max-h-96" />}
        <h1 className="text-3xl font-bold">{p.name[lang]}</h1>
        {p.company && <p className="text-sm text-muted-foreground">{p.company}</p>}
        {place && <p>{place}</p>}
        {p.description && <p className="whitespace-pre-line" dir="auto">{p.description}</p>}
        {p.images.length > 1 && (
          <div className="flex gap-2 overflow-x-auto">
            {p.images.slice(1).map((u) => <img key={u} loading="lazy" src={u} alt="" className="h-28 w-40 shrink-0 rounded-lg object-cover" />)}
          </div>
        )}

        <h2 className="text-2xl font-bold">{PAGE_TEXT.units[lang]}</h2>
        {/* A plain form, so filtering works without JavaScript and every result has its own address. */}
        <form method="get" className="flex flex-wrap items-end gap-3">
          {langQuery(lang) && <input type="hidden" name="lang" value={lang} />}
          {select('type', options('type'), UNIT_TYPE_NAMES)}
          {select('section', options('section'), SECTION_NAMES)}
          {select('state', options('state'), STATE_NAMES)}
          <button type="submit" className="rounded-lg bg-accent px-4 py-2 text-sm font-bold text-black">{PAGE_TEXT.show[lang]}</button>
        </form>

        {floors.length === 0 && <p className="text-muted-foreground">{PAGE_TEXT.none[lang]}</p>}
        {floors.map((f) => (
          <section key={f.floor} className="space-y-2">
            <h3 className="text-lg font-semibold text-accent">{floorName(f.floor, lang)}</h3>
            <ul className="grid gap-3 sm:grid-cols-2">
              {f.units.map((u) => (
                <li key={u.id} className="rounded-xl border border-border bg-card p-4 space-y-1">
                  <a href={`/p/${u.id}${langQuery(lang)}`} className="font-bold underline" dir="ltr">{u.code}</a>
                  <p className="text-sm">{UNIT_TYPE_NAMES[u.type][lang]} · {formatNumber(u.area, lang)} m²{u.bedrooms ? ` · ${formatNumber(u.bedrooms, lang)} ${SEO_I18N[lang].bed}` : ''}</p>
                  <p className="text-accent">{price(u, lang)}</p>
                  <p className="text-xs text-muted-foreground">{[u.section && SECTION_NAMES[u.section][lang], STATE_NAMES[u.state][lang]].filter(Boolean).join(' · ')}</p>
                  {u.state !== 'sold' && <Link href={`/?unit=${u.id}`} className="inline-block rounded-lg bg-accent px-4 py-2 text-sm font-bold text-black">{PAGE_TEXT.open[lang]}</Link>}
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p><Link href="/" className="underline">{SEO_I18N[lang].openApp}</Link></p>
        <SeoLangSwitch path={`/projects/${id}`} current={lang} />
      </div>
    </main>
  );
}
