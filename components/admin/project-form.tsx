'use client';

import { useState } from 'react';
import { adminApi, Btn, Card, Field, inputCls, GOLD } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { PROPS, UNIT_PROJECTS } from '@/lib/admin-panels-i18n';
import { COUNTRIES } from '@/lib/legal-profiles';
import { osmLink } from '@/lib/geocode';
import { shrinkImage } from '@/lib/shrink-image';
import { AMENITY_KEYS } from '@/lib/partner-projects';
import { MAX_PROJECT_IMAGES } from '@/lib/project-units';
import { BUILDING_PRESETS, UNIT_TYPES, UNIT_TYPE_ICONS, UNIT_TYPE_NAMES, type Row } from '@/lib/project-units-labels';
import ProjectPlanner from './project-planner';
import type { AdminProject, BuildingDraft, CapacityDraft, CustomDraft, LevelsDraft } from './project-levels';

type PropKey = keyof typeof PROPS;
const LANGS = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;
const OTHER_LANGS = LANGS.slice(1);
const API = '/api/admin/projects';
const PLAN_KEYS = ['label', 'downPct', 'months', 'extraPct'] as const;
const STAY_FIELDS = [['checkInTime', 'f_checkin', 'time'], ['checkOutTime', 'f_checkout', 'time'], ['maxGuests', 'f_guests', 'number'], ['minNights', 'f_minN', 'number'], ['maxNights', 'f_maxN', 'number']] as const;

type Translated = Record<string, { title?: string; location?: string; description?: string }>;

const levelsDraft = (l?: { floors: number; basements: number; mezzanine: boolean; customFloors: { code: string; name: Row; above: number }[] }): LevelsDraft => ({
  floors: String(l?.floors ?? ''), basements: String(l?.basements ?? 0), mezzanine: l?.mezzanine === true,
  customFloors: (l?.customFloors ?? []).map((c) => ({ code: c.code, name: c.name, above: String(c.above) })),
});

function draftOf(p: AdminProject | null) {
  return {
    shortCode: p?.shortCode ?? '', owner: '', name: { ...(p?.name ?? {}) } as Partial<Row>, country: p?.country ?? 'EG', city: p?.city ?? '', address: p?.address ?? '',
    description: p?.description ?? '', translations: { ...(p?.translations ?? {}) } as AdminProject['translations'],
    lat: p?.lat != null ? String(p.lat) : '', lng: p?.lng != null ? String(p.lng) : '',
    images: p?.images ?? [], videoUrl: p?.videoUrl ?? '', vrUrl: p?.vrUrl ?? '', brochureUrl: p?.brochureUrl ?? '', contractUrl: p?.contractUrl ?? '', customUrl: p?.customUrl ?? '',
    amenities: { ...(p?.amenities ?? {}) } as Record<string, boolean>, shariah: p?.shariah === true, featured: p?.featured === true, progress: String(p?.progress ?? 0),
    stay: Object.fromEntries(Object.entries(p?.stay ?? {}).map(([k, v]) => [k, String(v)])) as Record<string, string>,
    installments: (p?.installments ?? []).map((x) => ({ label: x.label, downPct: String(x.downPct), months: String(x.months), extraPct: String(x.extraPct) })),
    ...levelsDraft(p ?? undefined),
    buildings: (p?.buildings ?? []).map((b): BuildingDraft => ({ code: b.code, name: b.name, use: b.use, ...levelsDraft(b) })),
    capacity: (p?.capacity ?? []).map((c): CapacityDraft => ({ ...c, count: String(c.count) })),
  };
}

export default function ProjectForm({ initial, say, onClose }: { initial: AdminProject | null; say: (e: unknown) => void; onClose: () => void }) {
  const { lang, t } = useLabels(UNIT_PROJECTS);
  const { t: tp } = useLabels(PROPS);
  const fb = useFeedback();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(() => draftOf(initial));
  const [geoNote, setGeoNote] = useState('');
  type Draft = typeof f;
  const set = (patch: Partial<Draft>) => setF((cur) => ({ ...cur, ...patch }));

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (e) { say(e); } finally { setBusy(false); }
  };

  const send = async (url: string, file: Blob, name: string) => {
    const fd = new FormData();
    fd.append('file', new File([file], name, { type: file.type }));
    return (await adminApi<{ url: string }>(url, { method: 'POST', body: fd })).url;
  };
  const addImages = (files: File[]) => run(async () => {
    for (const file of files.slice(0, MAX_PROJECT_IMAGES - f.images.length)) {
      const url = await send('/api/admin/upload-image', await shrinkImage(file, 1600, 0.85, tp('imgRead')), 'photo.webp');
      setF((cur) => ({ ...cur, images: [...cur.images, url] }));
    }
  });
  const addPanorama = (file: File) => run(async () => {
    const url = await send('/api/admin/upload-image', await shrinkImage(file, 4096, 0.8, tp('imgRead')), 'pano.webp');
    set({ vrUrl: url });
  });
  const addPdf = (key: 'brochureUrl' | 'contractUrl', file: File) => run(async () => set({ [key]: await send('/api/admin/upload-contract', file, file.name) }));

  const findOnMap = () => run(async () => {
    const location = [f.address, f.city].filter(Boolean).join(', ');
    if (!location) { fb.notify('error', tp('aLocFirst')); return; }
    setGeoNote('');
    try {
      const hit = await adminApi<{ lat: number; lng: number; label: string }>('/api/admin/geocode', { method: 'POST', body: JSON.stringify({ location, country: f.country }) });
      set({ lat: String(hit.lat), lng: String(hit.lng) });
      setGeoNote('✅ ' + hit.label);
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setGeoNote('❌ ' + (/not found/i.test(m) ? tp('geoNotFound') : m || tp('geoFail')));
    }
  });

  const translate = (title: string, location: string, description: string) =>
    adminApi<{ translations: Translated }>('/api/admin/translate', { method: 'POST', body: JSON.stringify({ title, location, description, all: true }) }).then((d) => d.translations ?? {});
  // Fills the languages that are still empty (or only repeat the English); what the admin wrote stays.
  const filled = (name: Partial<Row>, from: Translated): Partial<Row> => ({
    ...name,
    ...Object.fromEntries(OTHER_LANGS.filter((l) => !name[l] || name[l] === name.en).map((l) => [l, from[l]?.title ?? name[l] ?? ''])),
  });
  const needsNames = (name: Partial<Row>) => !!name.en && OTHER_LANGS.some((l) => !name[l] || name[l] === name.en);

  const autoTranslate = () => run(async () => {
    const title = f.name.en?.trim();
    if (!title) { fb.notify('error', t('err_name')); return; }
    const main = await translate(title, [f.address, f.city].filter(Boolean).join(', '), f.description);
    const translations: AdminProject['translations'] = Object.fromEntries(LANGS.map((l) => [l, { location: main[l]?.location ?? '', description: main[l]?.description ?? '' }]));
    const names = async (name: Partial<Row>) => (needsNames(name) ? filled(name, await translate(name.en!, '', '')) : name);
    const buildings: BuildingDraft[] = [];
    for (const b of f.buildings) {
      const customFloors: CustomDraft[] = [];
      for (const c of b.customFloors) customFloors.push({ ...c, name: await names(c.name) });
      buildings.push({ ...b, name: await names(b.name), customFloors });
    }
    set({ name: filled(f.name, main), translations, buildings });
    fb.notify('ok', t('translated'));
  });

  const save = () => run(async () => {
    if (!osmLink(f.lat, f.lng) && !(await fb.confirm({ title: tp('aNoCoords') })).ok) return;
    const body = JSON.stringify({ ...f, floors: f.floors === '' && f.buildings.length ? 0 : f.floors === '' ? -1 : Number(f.floors), progress: Number(f.progress || 0) });
    await adminApi(initial ? `${API}?id=${encodeURIComponent(initial.id)}` : API, { method: initial ? 'PATCH' : 'POST', body });
    fb.notify('ok', initial ? t('savedSync') : t('saved'));
    onClose();
  });

  const input = (key: 'shortCode' | 'city' | 'address' | 'owner' | 'lat' | 'lng' | 'videoUrl' | 'vrUrl' | 'customUrl' | 'progress', label: string) => (
    <Field label={label}>
      <input className={inputCls} value={f[key]} inputMode={key === 'lat' || key === 'lng' || key === 'progress' ? 'decimal' : undefined} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  );
  const heading = (text: string) => <p className="text-sm font-bold" style={{ color: GOLD }}>{text}</p>;
  const check = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <label key={label} className="flex items-center gap-1.5 text-sm text-foreground"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
  );
  const fileBtn = (label: string, accept: string, multiple: boolean, onFiles: (files: File[]) => void) => (
    <label className={`cursor-pointer rounded-lg bg-accent px-3 py-2 text-xs font-bold text-black ${busy ? 'opacity-50' : ''}`}>
      {busy ? tp('uploading') : label}
      <input type="file" accept={accept} multiple={multiple} disabled={busy} className="hidden"
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) onFiles(files); }} />
    </label>
  );

  const levels = (l: LevelsDraft, change: (patch: Partial<LevelsDraft>) => void) => (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={t('f_floors')}><input className={inputCls} inputMode="numeric" value={l.floors} onChange={(e) => change({ floors: e.target.value })} /></Field>
        <Field label={t('f_basements')}><input className={inputCls} inputMode="numeric" value={l.basements} onChange={(e) => change({ basements: e.target.value })} /></Field>
      </div>
      {check(t('f_mezzanine'), l.mezzanine, (mezzanine) => change({ mezzanine }))}
      {l.customFloors.map((c, i) => {
        const edit = (patch: Partial<CustomDraft>) => change({ customFloors: l.customFloors.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
        return (
          <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <input className={inputCls} dir="ltr" placeholder={t('cf_code')} aria-label={t('cf_code')} value={c.code} onChange={(e) => edit({ code: e.target.value.toUpperCase() })} />
            <input className={inputCls} placeholder={t('f_name', { lang: 'en' })} aria-label={t('f_name', { lang: 'en' })} value={c.name.en ?? ''} onChange={(e) => edit({ name: { ...c.name, en: e.target.value } })} />
            <input className={inputCls} dir="auto" placeholder={t('f_name', { lang: 'ar' })} aria-label={t('f_name', { lang: 'ar' })} value={c.name.ar ?? ''} onChange={(e) => edit({ name: { ...c.name, ar: e.target.value } })} />
            <input className={inputCls} inputMode="numeric" placeholder={t('cf_above')} aria-label={t('cf_above')} value={c.above} onChange={(e) => edit({ above: e.target.value })} />
            <Btn small kind="danger" onClick={() => change({ customFloors: l.customFloors.filter((_, j) => j !== i) })}>{t('remove')}</Btn>
          </div>
        );
      })}
      <Btn small kind="ghost" onClick={() => change({ customFloors: [...l.customFloors, { code: '', name: {}, above: l.floors || '0' }] })}>{t('cf_add')}</Btn>
    </div>
  );

  const setBuilding = (i: number, patch: Partial<BuildingDraft>) => setF((cur) => ({ ...cur, buildings: cur.buildings.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));
  // A second tower of the same kind gets the next free code.
  const freeCode = (code: string) => {
    const taken = new Set(f.buildings.map((b) => b.code));
    let next = code;
    for (let n = 2; taken.has(next); n++) next = `${code.slice(0, 4)}${n}`;
    return next;
  };
  const addBuilding = (code: string, use: BuildingDraft['use'], name: Partial<Row>) =>
    set({ buildings: [...f.buildings, { code: freeCode(code), name, use, floors: '1', basements: '0', mezzanine: false, customFloors: [] }] });

  return (
    <Card title={initial ? `${initial.name[lang]} · ${initial.shortCode}` : t('newProject')} right={<Btn kind="ghost" small onClick={onClose}>{t('cancel')}</Btn>}>
      <div className="space-y-4">
        {!initial && input('shortCode', t('f_shortCode'))}
        <div className="grid gap-2 sm:grid-cols-2">
          {LANGS.map((l) => (
            <Field key={l} label={t('f_name', { lang: l })}>
              <input className={inputCls} dir="auto" value={f.name[l] ?? ''} onChange={(e) => set({ name: { ...f.name, [l]: e.target.value } })} />
            </Field>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('f_country')}>
            <select className={inputCls} value={f.country} onChange={(e) => set({ country: e.target.value })}>
              {Object.entries(COUNTRIES).map(([code, c]) => <option key={code} value={code}>{c[lang]}</option>)}
            </select>
          </Field>
          {input('city', t('f_city'))}
          <div className="sm:col-span-2">{input('address', t('f_address'))}</div>
          {input('lat', tp('f_lat'))}
          {input('lng', tp('f_lng'))}
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Btn small onClick={findOnMap} disabled={busy}>{tp('geoBtn')}</Btn>
            {osmLink(f.lat, f.lng) && <a href={osmLink(f.lat, f.lng) as string} target="_blank" rel="noopener noreferrer" className="text-xs text-accent underline">{tp('mapCheck')}</a>}
            {geoNote && <span role="status" className="text-xs text-foreground/80">{geoNote}</span>}
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-accent/30 p-3">
          <Field label={t('f_description')}><textarea className={inputCls} dir="auto" rows={4} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
          <Btn small onClick={autoTranslate} disabled={busy}>{busy ? tp('trBusy') : t('trBtn')}</Btn>
          {LANGS.map((l) => (
            <details key={l} className="rounded-lg bg-input p-2">
              <summary className="cursor-pointer text-sm" style={{ color: GOLD }}>{l === 'en' ? 'English' : tp(`lang_${l}` as PropKey)} {f.translations[l]?.description ? '✅' : ''}</summary>
              <div dir={l === 'ar' || l === 'ur' ? 'rtl' : 'ltr'} className="mt-2 space-y-2">
                <input className={inputCls} placeholder={`location (${l})`} aria-label={`location (${l})`} value={f.translations[l]?.location ?? ''} onChange={(e) => set({ translations: { ...f.translations, [l]: { ...f.translations[l], location: e.target.value } } })} />
                <textarea rows={3} className={inputCls} placeholder={`description (${l})`} aria-label={`description (${l})`} value={f.translations[l]?.description ?? ''} onChange={(e) => set({ translations: { ...f.translations, [l]: { ...f.translations[l], description: e.target.value } } })} />
              </div>
            </details>
          ))}
        </div>

        <div className="space-y-3 rounded-xl border border-accent/30 p-3">
          {heading(t('buildingsTitle'))}
          <p className="text-xs text-muted-foreground">{t('buildingsHelp')}</p>
          {f.buildings.map((b, i) => (
            <details key={i} open className="rounded-lg bg-input p-3">
              <summary className="cursor-pointer text-sm font-bold text-foreground">{b.use === 'mixed' ? '🏙️' : UNIT_TYPE_ICONS[b.use]} {b.name[lang] || b.name.en || t('b_new')} <span dir="ltr" className="text-xs text-muted-foreground">{b.code}</span></summary>
              <div className="mt-2 space-y-2">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label={t('b_code')}><input className={inputCls} dir="ltr" value={b.code} onChange={(e) => {
                    const code = e.target.value.toUpperCase();
                    setBuilding(i, { code });
                    setF((cur) => ({ ...cur, capacity: cur.capacity.map((c) => (c.building === b.code ? { ...c, building: code } : c)) }));
                  }} /></Field>
                  <Field label={t('b_use')}>
                    <select className={inputCls} value={b.use} onChange={(e) => setBuilding(i, { use: e.target.value as BuildingDraft['use'] })}>
                      <option value="mixed">🏙️ {t('use_mixed')}</option>
                      {UNIT_TYPES.map((u) => <option key={u} value={u}>{UNIT_TYPE_ICONS[u]} {UNIT_TYPE_NAMES[u][lang]}</option>)}
                    </select>
                  </Field>
                  <Field label={t('f_name', { lang: 'en' })}><input className={inputCls} value={b.name.en ?? ''} onChange={(e) => setBuilding(i, { name: { ...b.name, en: e.target.value } })} /></Field>
                  <Field label={t('f_name', { lang: 'ar' })}><input className={inputCls} dir="auto" value={b.name.ar ?? ''} onChange={(e) => setBuilding(i, { name: { ...b.name, ar: e.target.value } })} /></Field>
                </div>
                {levels(b, (patch) => setBuilding(i, patch))}
                <Btn small kind="danger" onClick={() => set({ buildings: f.buildings.filter((_, j) => j !== i), capacity: f.capacity.filter((c) => c.building !== b.code) })}>{t('b_remove')}</Btn>
              </div>
            </details>
          ))}
          <div className="flex flex-wrap gap-2">
            {BUILDING_PRESETS.map((p) => <Btn key={p.code} small kind="ghost" onClick={() => addBuilding(p.code, p.use, p.name)}>+ {UNIT_TYPE_ICONS[p.use]} {p.name[lang]}</Btn>)}
            <Btn small kind="ghost" onClick={() => addBuilding('B', 'mixed', {})}>+ {t('b_custom')}</Btn>
          </div>
          {f.buildings.length === 0 && levels(f, set)}
        </div>

        <ProjectPlanner buildings={f.buildings} project={f} capacity={f.capacity} tally={initial?.tally ?? []} onChange={(capacity) => set({ capacity })} />

        <div className="space-y-3 rounded-xl border border-accent/30 p-3">
          {heading(tp('mediaTitle'))}
          <div className="flex flex-wrap gap-2">
            {f.images.length < MAX_PROJECT_IMAGES && fileBtn(t('addImages', { n: f.images.length, max: MAX_PROJECT_IMAGES }), 'image/jpeg,image/png,image/webp', true, addImages)}
            {fileBtn(tp('pano'), 'image/*', false, ([file]) => addPanorama(file))}
            {fileBtn(t('brochure'), 'application/pdf', false, ([file]) => addPdf('brochureUrl', file))}
            {fileBtn(tp('pdf'), 'application/pdf', false, ([file]) => addPdf('contractUrl', file))}
          </div>
          {f.images.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {f.images.map((u, i) => (
                <div key={u} className="text-center">
                  <img src={u} alt="" className="h-20 w-24 rounded-lg object-cover" />
                  <Btn small kind="ghost" onClick={() => set({ images: f.images.filter((x) => x !== u) })}>{t('removeImage', { n: i + 1 })}</Btn>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-3 text-xs">
            {f.brochureUrl && <span className="text-green-400">{t('brochureOk')} <button type="button" className="text-red-400" onClick={() => set({ brochureUrl: '' })}>{tp('removeLink')}</button></span>}
            {f.contractUrl && <span className="text-green-400">{tp('contractOk')} <button type="button" className="text-red-400" onClick={() => set({ contractUrl: '' })}>{tp('removeLink')}</button></span>}
          </div>
          {input('videoUrl', t('f_video'))}
          {input('vrUrl', tp('vrUrl'))}
          {input('customUrl', tp('f_customUrl'))}
        </div>

        <div className="space-y-2 rounded-xl border border-accent/30 p-3">
          {heading(t('featuresTitle'))}
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {AMENITY_KEYS.map((k) => check(tp(`am_${k}` as PropKey), f.amenities[k] === true, (v) => set({ amenities: { ...f.amenities, [k]: v } })))}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {check(tp('c_featured'), f.featured, (featured) => set({ featured }))}
            {check(tp('c_shariah'), f.shariah, (shariah) => set({ shariah }))}
          </div>
          {input('progress', t('f_progress'))}
        </div>

        <div className="space-y-2 rounded-xl border border-accent/30 p-3">
          {heading(tp('plansTitle'))}
          <p className="text-xs text-muted-foreground">{t('plansHelp')}</p>
          {f.installments.map((p, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {PLAN_KEYS.map((k) => (
                <input key={k} className={inputCls} placeholder={tp(`plan_${k}`)} aria-label={tp(`plan_${k}`)} inputMode={k === 'label' ? undefined : 'decimal'} value={p[k]}
                  onChange={(e) => set({ installments: f.installments.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) })} />
              ))}
              <Btn small kind="danger" onClick={() => set({ installments: f.installments.filter((_, j) => j !== i) })}>{tp('planRemove')}</Btn>
            </div>
          ))}
          {f.installments.length < 3 && <Btn small kind="ghost" onClick={() => set({ installments: [...f.installments, { label: '', downPct: '10', months: '60', extraPct: '0' }] })}>{tp('planAdd')}</Btn>}
        </div>

        <div className="space-y-2 rounded-xl border border-accent/30 p-3">
          {heading(t('stayTitle'))}
          <div className="grid gap-2 sm:grid-cols-3">
            {STAY_FIELDS.map(([key, label, type]) => (
              <Field key={key} label={tp(label)}><input className={inputCls} type={type} value={f.stay[key] ?? ''} onChange={(e) => set({ stay: { ...f.stay, [key]: e.target.value } })} /></Field>
            ))}
          </div>
        </div>

        {!initial && input('owner', t('f_owner'))}
        <div className="flex gap-2">
          <Btn onClick={save} disabled={busy}>{t('save')}</Btn>
          <Btn kind="ghost" onClick={onClose}>{t('cancel')}</Btn>
        </div>
      </div>
    </Card>
  );
}
