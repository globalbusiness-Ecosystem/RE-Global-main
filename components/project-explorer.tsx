'use client';

import { useState } from 'react';
import Link from 'next/link';
import { byFloor, filterOptions, filterUnits, fitFilter, type FilterKey, type PublicUnit, type UnitFilter } from '@/lib/project-page';
import { PAGE_TEXT, SECTION_NAMES, STATE_NAMES } from '@/lib/project-page-labels';
import { floorLabel } from '@/lib/project-structure';
import { unitIcon, unitKindName, UNIT_TYPE_ICONS, UNIT_TYPE_NAMES, type Row, type UnitType } from '@/lib/project-units-labels';
import { formatMoney, formatNumber } from '@/lib/format';
import { bookingStrings } from '@/lib/booking-i18n';
import { SEO_I18N, langQuery, type SeoLang } from '@/lib/seo-i18n';
import { PropertyQRCode } from '@/components/property-qr-code';

// Floors drawn at first; a tower with hundreds of units stays light on a phone until more is asked for.
const FLOORS_AT_ONCE = 12;
const STATE_TONE = { available: 'text-green-400', reserved: 'text-yellow-400', sold: 'text-red-400' } as const;

type Props = {
  units: PublicUnit[]; buildings: { code: string; name: Row }[]; customFloors: Record<string, Row>; initial: UnitFilter; lang: SeoLang;
};

// Filtering is instant here; the plain form underneath still filters by address when JavaScript is off.
export function ProjectExplorer({ units, buildings, customFloors, initial, lang }: Props) {
  const [filter, setFilter] = useState<UnitFilter>(initial);
  const [limit, setLimit] = useState(FLOORS_AT_ONCE);
  const [qr, setQr] = useState('');
  const shown = filterUnits(units, filter);
  const floors = byFloor(shown, buildings.map((b) => b.code));
  const buildingName = (code: string) => buildings.find((b) => b.code === code)?.name[lang] ?? code;
  const floorName = (building: string, code: string) => floorLabel(code, lang, customFloors[`${building}|${code}`]);

  const choose = (key: FilterKey, value: string) => {
    const next = fitFilter(units, { ...filter, [key]: value || undefined });
    setFilter(next);
    setLimit(FLOORS_AT_ONCE);
    const url = new URL(window.location.href);
    for (const k of ['building', 'floor', 'type', 'section', 'state'] as const) {
      const v = k === 'floor' ? next.floorCode : next[k];
      if (v) url.searchParams.set(k, v);
      else url.searchParams.delete(k);
    }
    window.history.replaceState(window.history.state, '', url);
  };

  const select = (key: FilterKey, label: string, name: (v: string) => string) => {
    const options = filterOptions(units, filter, key);
    if (!options.length) return null;
    return (
      <label className="text-sm">
        <span className="mb-1 block text-muted-foreground">{label}</span>
        <select name={key === 'floorCode' ? 'floor' : key} value={filter[key] ?? ''} onChange={(e) => choose(key, e.target.value)} className="rounded-lg border border-border bg-card px-3 py-2">
          <option value="">{PAGE_TEXT.all[lang]}</option>
          {options.map((v) => <option key={v} value={v}>{name(v)}</option>)}
        </select>
      </label>
    );
  };

  const price = (u: PublicUnit) => {
    const per = u.section === 'hotel' ? bookingStrings(lang).perNight : u.section === 'rent' ? bookingStrings(lang).perMonth : '';
    return formatMoney(u.price, u.currency, lang) + (per ? ` / ${per}` : '');
  };

  return (
    <div className="space-y-4">
      <form method="get" onSubmit={(e) => e.preventDefault()} className="flex flex-wrap items-end gap-3">
        {langQuery(lang) && <input type="hidden" name="lang" value={lang} />}
        {select('building', PAGE_TEXT.building[lang], buildingName)}
        {select('floorCode', PAGE_TEXT.floorLabel[lang], (v) => floorName(filter.building ?? '', v))}
        {select('type', PAGE_TEXT.type[lang], (v) => `${UNIT_TYPE_ICONS[v as UnitType]} ${UNIT_TYPE_NAMES[v as UnitType][lang]}`)}
        {select('section', PAGE_TEXT.section[lang], (v) => SECTION_NAMES[v as keyof typeof SECTION_NAMES][lang])}
        {select('state', PAGE_TEXT.state[lang], (v) => STATE_NAMES[v as keyof typeof STATE_NAMES][lang])}
        <noscript><button type="submit" className="rounded-lg bg-accent px-4 py-2 text-sm font-bold text-black">{PAGE_TEXT.show[lang]}</button></noscript>
      </form>
      <p role="status" className="text-xs text-muted-foreground">{PAGE_TEXT.showing[lang].replace('{n}', formatNumber(shown.length, lang)).replace('{t}', formatNumber(units.length, lang))}</p>

      {floors.length === 0 && <p className="text-muted-foreground">{PAGE_TEXT.none[lang]}</p>}
      {floors.slice(0, limit).map((f) => (
        <section key={`${f.building}|${f.floorCode}`} className="space-y-2">
          <h3 className="text-lg font-semibold text-accent">{[f.building && buildingName(f.building), floorName(f.building, f.floorCode)].filter(Boolean).join(' · ')}</h3>
          <ul className="grid gap-3 sm:grid-cols-2">
            {f.units.map((u) => (
              <li key={u.id} className="rounded-xl border border-border bg-card p-4 space-y-1">
                <a href={`/p/${u.id}${langQuery(lang)}`} className="font-bold underline" dir="ltr">{u.code}</a>
                <p className="text-sm"><span aria-hidden>{unitIcon(u.type, u.subtype)} </span>{unitKindName(u.type, u.subtype, lang)} · {formatNumber(u.area, lang)} m²{u.bedrooms ? ` · ${formatNumber(u.bedrooms, lang)} ${SEO_I18N[lang].bed}` : ''}</p>
                <p className="text-accent">{price(u)}</p>
                <p className="text-xs text-muted-foreground">
                  {u.section && <>{SECTION_NAMES[u.section][lang]} · </>}
                  <span className={STATE_TONE[u.state]}>{STATE_NAMES[u.state][lang]}</span>
                  {u.construction && <> · {STATE_NAMES.construction[lang]}</>}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {u.state !== 'sold' && <Link href={`/?unit=${u.id}`} className="inline-block rounded-lg bg-accent px-4 py-2 text-sm font-bold text-black">{PAGE_TEXT.open[lang]}</Link>}
                  <button type="button" aria-expanded={qr === u.id} onClick={() => setQr(qr === u.id ? '' : u.id)} className="rounded-lg border border-accent px-3 py-2 text-xs font-semibold text-accent">{PAGE_TEXT.qr[lang]}</button>
                </div>
                {/* A web address, so any phone camera opens the unit. */}
                {qr === u.id && <PropertyQRCode propertyId={u.id} value={`${window.location.origin}/p/${u.id}${langQuery(lang)}`} size={140} className="rounded" />}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {floors.length > limit && <button type="button" onClick={() => setLimit(limit + FLOORS_AT_ONCE)} className="w-full rounded-lg border border-accent py-2 text-sm font-bold text-accent">{PAGE_TEXT.more[lang]}</button>}
    </div>
  );
}
