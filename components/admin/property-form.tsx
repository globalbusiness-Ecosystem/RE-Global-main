'use client';

import { useState } from 'react';
import { adminApi, Btn, Card, Field, inputCls, GOLD } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { PROPS, TYPE_NAMES, typeLabel } from '@/lib/admin-panels-i18n';
import { osmLink } from '@/lib/geocode';
import PropertyOwnerPanel from './property-owner-panel';
import { hasValidCoords } from '@/lib/map-focus';
import { AMENITY_KEYS } from '@/lib/partner-projects';

type Key = keyof typeof PROPS;
const TR_LANGS: { code: string; label: Key }[] = [
  { code: 'ar', label: 'lang_ar' }, { code: 'fr', label: 'lang_fr' }, { code: 'es', label: 'lang_es' },
  { code: 'pt', label: 'lang_pt' }, { code: 'ur', label: 'lang_ur' }, { code: 'zh', label: 'lang_zh' },
];
const PROPERTY_TYPES = ['apartment', 'villa', 'penthouse', 'commercial'];
const STATUSES = ['available', 'sold', 'under_construction'];

import { COUNTRIES } from '@/lib/legal-profiles';
const COUNTRY_CODES = ['', ...Object.keys(COUNTRIES)];

type Tr = Record<string, Record<string, string>>;
type Plan = { label: string; downPct: string; months: string; extraPct: string };
const toPlanRow = (p: Partial<Record<keyof Plan, unknown>>): Plan => ({ label: String(p.label ?? ''), downPct: String(p.downPct ?? ''), months: String(p.months ?? ''), extraPct: String(p.extraPct ?? '0') });

function blank() {
  return {
    title: '', price: '', payAmountPi: '', cardPrice: '', totalShares: '', currency: 'Pi', location: '', country: '', type: 'buy', propertyType: 'apartment', status: 'available',
    bedrooms: '', bathrooms: '', area: '', lat: '', lng: '', description: '', image: '', images: [] as string[],
    customUrl: '', installments: [] as Plan[],
    vrUrl: '', contractUrl: '', tokenized: false, featured: false, hidden: false, shariah: false,
    checkInTime: '', checkOutTime: '', maxGuests: '', minNights: '', maxNights: '',
    amenities: Object.fromEntries(AMENITY_KEYS.map((k) => [k, false])) as Record<string, boolean>,
  };
}

function fromProperty(p: any) {
  const f = blank();
  return {
    ...f,
    title: p.title || '', price: String(p.price ?? ''), payAmountPi: p.payAmountPi ? String(p.payAmountPi) : '', cardPrice: p.cardPrice ? String(p.cardPrice) : '', totalShares: p.totalShares ? String(p.totalShares) : '', currency: p.currency || 'Pi', location: p.location || '', country: p.country || '',
    type: p.type || 'buy', propertyType: p.propertyType || 'apartment', status: p.status || 'available',
    bedrooms: p.bedrooms ? String(p.bedrooms) : '', bathrooms: p.bathrooms ? String(p.bathrooms) : '', area: p.area ? String(p.area) : '',
    lat: p.lat !== undefined ? String(p.lat) : '', lng: p.lng !== undefined ? String(p.lng) : '',
    description: p.description || '', image: p.image || '', images: (Array.isArray(p.images) ? p.images : []) as string[],
    customUrl: p.customUrl || '', installments: (Array.isArray(p.installments) ? p.installments.map(toPlanRow) : []) as Plan[],
    vrUrl: p.vrUrl || '', contractUrl: p.contractUrl || '', tokenized: p.tokenized === true, featured: p.featured === true,
    checkInTime: p.checkInTime || '', checkOutTime: p.checkOutTime || '', maxGuests: p.maxGuests ? String(p.maxGuests) : '',
    minNights: p.minNights ? String(p.minNights) : '', maxNights: p.maxNights ? String(p.maxNights) : '',
    hidden: p.hidden === true, shariah: p.shariah === true, amenities: { ...f.amenities, ...(p.amenities || {}) },
  };
}

// Shrinks the photo in the browser (max dimension, JPEG) so it uploads fast on mobile data.
function shrink(file: File, failMsg: string, maxDim = 1600): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const src = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(src);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error(failMsg))), 'image/jpeg', 0.85);
    };
    img.onerror = () => reject(new Error(failMsg));
    img.src = src;
  });
}

// `submit` sends the same fields somewhere else: the full edit of a partner project, which may not have a listing yet.
export default function PropertyForm({ initial, onSaved, onCancel, submit }: { initial: any | null; onSaved: () => void; onCancel: () => void; submit?: (body: Record<string, unknown>) => Promise<unknown> }) {
  const { lang, t } = useLabels(PROPS);
  const fb = useFeedback();
  const err = (e: unknown, fallback: string) => {
    const m = (e instanceof Error && e.message) || fallback;
    fb.notify('error', '❌ ' + (m === 'shares_required' ? t('sharesRequired') : m === 'instalment_project' ? t('instalmentProject') : m === 'project_unpublished' ? t('projectUnpublished') : m));
  };
  const editing = !!initial?.id || !!submit;
  const [form, setForm] = useState(() => (initial ? fromProperty(initial) : blank()));
  const [tr, setTr] = useState<Tr>(() => (initial?.translations as Tr) || {});
  const [busy, setBusy] = useState(false);
  const [trBusy, setTrBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoNote, setGeoNote] = useState('');
  const set = (patch: Partial<ReturnType<typeof blank>>) => setForm((f) => ({ ...f, ...patch }));
  const setTrField = (lang: string, key: string, value: string) =>
    setTr((prev) => ({ ...prev, [lang]: { ...(prev[lang] || {}), [key]: value } }));

  const text = (key: keyof ReturnType<typeof blank>, label: string, type = 'text') => (
    <Field label={label}>
      <input type={type} inputMode={type === 'number' ? 'decimal' : undefined} className={inputCls} value={form[key] as string}
        onChange={(e) => set({ [key]: e.target.value } as any)} />
    </Field>
  );
  const select = (key: 'currency' | 'type' | 'propertyType' | 'status' | 'country', label: string, opts: [string, string][]) => (
    <Field label={label}>
      <select className={inputCls} value={form[key]} onChange={(e) => set({ [key]: e.target.value } as any)}>
        {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </Field>
  );

  const upload = async (file: File, target: 'main' | 'extra' | 'pano') => {
    setBusy(true);
    try {
      let blob = await shrink(file, t('imgRead'), target === 'pano' ? 4096 : 1600);
      if (blob.size > 3.8 * 1024 * 1024) blob = await shrink(file, t('imgRead'), 2800);
      const fd = new FormData();
      fd.append('file', new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
      const data = await adminApi<{ url: string }>('/api/admin/upload-image', { method: 'POST', body: fd });
      if (!data.url) throw new Error(t('uploadFail'));
      if (target === 'main') set({ image: data.url });
      else if (target === 'pano') set({ vrUrl: data.url });
      else setForm((f) => ({ ...f, images: [...f.images, data.url] }));
    } catch (e) {
      err(e, t('uploadFail'));
    } finally {
      setBusy(false);
    }
  };

  const uploadContract = async (file: File) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await adminApi<{ url: string }>('/api/admin/upload-contract', { method: 'POST', body: fd });
      set({ contractUrl: data.url });
    } catch (e) {
      err(e, t('contractFail'));
    } finally {
      setBusy(false);
    }
  };

  const autoTranslate = async () => {
    if (!form.title.trim()) { fb.notify('error', t('aTitleFirst')); return; }
    setTrBusy(true);
    try {
      const data = await adminApi<{ translations: Tr }>('/api/admin/translate', {
        method: 'POST',
        body: JSON.stringify({ title: form.title, location: form.location, description: form.description }),
      });
      setTr(data.translations || {});
    } catch (e) {
      err(e, t('trFail'));
    } finally {
      setTrBusy(false);
    }
  };

  const findOnMap = async () => {
    if (!form.location.trim()) { fb.notify('error', t('aLocFirst')); return; }
    setGeoBusy(true);
    setGeoNote('');
    try {
      const hit = await adminApi<{ lat: number; lng: number; label: string }>('/api/admin/geocode', {
        method: 'POST',
        body: JSON.stringify({ location: form.location, country: form.country }),
      });
      set({ lat: String(hit.lat), lng: String(hit.lng) });
      setGeoNote('✅ ' + hit.label);
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setGeoNote('❌ ' + (/not found/i.test(m) ? t('geoNotFound') : m || t('geoFail')));
    } finally {
      setGeoBusy(false);
    }
  };

  const save = async () => {
    if (!form.title.trim()) { fb.notify('error', t('aTitle')); return; }
    if (!hasValidCoords(form.lat, form.lng) && !(await fb.confirm({ title: t('aNoCoords') })).ok) return;
    setSaving(true);
    try {
      const fields = {
        ...form, translations: tr,
        titleAr: tr.ar?.title || '', locationAr: tr.ar?.location || '', descriptionAr: tr.ar?.description || '',
        price: Number(form.price) || 0, bedrooms: Number(form.bedrooms) || 0, bathrooms: Number(form.bathrooms) || 0, area: Number(form.area) || 0,
      };
      if (submit) await submit(fields);
      else await adminApi(editing ? '/api/admin/properties?id=' + encodeURIComponent(initial.id) : '/api/admin/properties', {
        method: editing ? 'PATCH' : 'POST', body: JSON.stringify(fields),
      });
      onSaved();
    } catch (e) {
      err(e, t('saveFail'));
    } finally {
      setSaving(false);
    }
  };

  const fileBtn = (label: string, accept: string, onFile: (f: File) => void) => (
    <label className={`cursor-pointer rounded-lg bg-accent px-3 py-2 text-xs font-bold text-black ${busy ? 'opacity-50' : ''}`}>
      {busy ? t('uploading') : label}
      <input type="file" accept={accept} disabled={busy} className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </label>
  );

  return (
    <Card title={editing ? t('formEdit', { title: initial.title }) : t('formNew')}
      right={<Btn kind="ghost" small onClick={onCancel}>{t('cancel')}</Btn>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">{text('title', t('f_title'))}</div>
        {text('price', t('f_price'), 'number')}
        {select('currency', t('f_currency'), [['Pi', 'Pi'], ['USD', t('cur_usd')], ...['EGP', 'EUR', 'GBP', 'AED', 'SAR'].map((c): [string, string] => [c, c])])}
        <div className="sm:col-span-2">{text('totalShares', t('f_shares'), 'number')}</div>
        <div className="sm:col-span-2">{text('payAmountPi', t('f_pay'), 'number')}</div>
        <div className="sm:col-span-2">{text('cardPrice', t('f_card'), 'number')}</div>
        <div className="sm:col-span-2">{text('location', t('f_location'))}</div>
        {select('country', t('f_country'), COUNTRY_CODES.map((c) => [c, c === '' ? t('country_none') : COUNTRIES[c]?.[lang] ?? c]))}
        {select('type', t('f_type'), Object.keys(TYPE_NAMES).map((k) => [k, typeLabel(k, lang)]))}
        {select('propertyType', t('f_ptype'), PROPERTY_TYPES.map((k) => [k, t(`pt_${k}` as Key)]))}
        {select('status', t('f_status'), STATUSES.map((k) => [k, t(`status_${k}` as Key)]))}
        {text('area', t('f_area'), 'number')}
        {text('bedrooms', t('f_beds'), 'number')}
        {text('bathrooms', t('f_baths'), 'number')}
        {(form.type === 'hotel' || form.type === 'rent') && text('checkInTime', t('f_checkin'), 'time')}
        {(form.type === 'hotel' || form.type === 'rent') && text('checkOutTime', t('f_checkout'), 'time')}
        {(form.type === 'hotel' || form.type === 'rent') && text('maxGuests', t('f_guests'), 'number')}
        {form.type === 'hotel' && text('minNights', t('f_minN'), 'number')}
        {form.type === 'hotel' && text('maxNights', t('f_maxN'), 'number')}
        {text('lat', t('f_lat'), 'number')}
        {text('lng', t('f_lng'), 'number')}
        <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
          <Btn small onClick={findOnMap} disabled={geoBusy}>{geoBusy ? t('geoBusy') : t('geoBtn')}</Btn>
          {osmLink(form.lat, form.lng) && (
            <a href={osmLink(form.lat, form.lng) as string} target="_blank" rel="noopener noreferrer" className="text-xs text-accent underline">{t('mapCheck')}</a>
          )}
          {geoNote && <span className="text-xs text-foreground/80">{geoNote}</span>}
        </div>
        <div className="sm:col-span-2">
          <Field label={t('f_desc')}>
            <textarea rows={4} className={inputCls} value={form.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </div>
      </div>

      <div className="mt-4 space-y-3 rounded-xl border border-accent/30 p-3">
        {text('customUrl', t('f_customUrl'), 'url')}
        <p className="text-sm font-bold" style={{ color: GOLD }}>{t('plansTitle')}</p>
        {form.installments.map((p, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {(['label', 'downPct', 'months', 'extraPct'] as const).map((k) => (
              <input key={k} className={inputCls} placeholder={t(`plan_${k}`)} aria-label={t(`plan_${k}`)} inputMode={k === 'label' ? undefined : 'decimal'} value={p[k]}
                onChange={(e) => set({ installments: form.installments.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) })} />
            ))}
            <Btn small kind="danger" onClick={() => set({ installments: form.installments.filter((_, j) => j !== i) })}>{t('planRemove')}</Btn>
          </div>
        ))}
        {form.installments.length < 3 && <Btn small kind="ghost" onClick={() => set({ installments: [...form.installments, { label: '', downPct: '10', months: '60', extraPct: '0' }] })}>{t('planAdd')}</Btn>}
      </div>

      <div className="mt-4 rounded-xl border border-accent/30 p-3">
        <p className="mb-2 text-sm font-bold" style={{ color: GOLD }}>{t('trTitle')}</p>
        <Btn small onClick={autoTranslate} disabled={trBusy}>{trBusy ? t('trBusy') : t('trBtn')}</Btn>
        <div className="mt-3 space-y-2">
          {TR_LANGS.map((l) => (
            <details key={l.code} className="rounded-lg bg-input p-2">
              <summary className="cursor-pointer text-sm" style={{ color: GOLD }}>{t(l.label)} {tr[l.code]?.title ? '✅' : ''}</summary>
              <div dir={l.code === 'ar' || l.code === 'ur' ? 'rtl' : 'ltr'} className="mt-2 space-y-2">
                <input className={inputCls} placeholder={`title (${l.code})`} aria-label={`title (${l.code})`} value={tr[l.code]?.title || ''} onChange={(e) => setTrField(l.code, 'title', e.target.value)} />
                <input className={inputCls} placeholder={`location (${l.code})`} aria-label={`location (${l.code})`} value={tr[l.code]?.location || ''} onChange={(e) => setTrField(l.code, 'location', e.target.value)} />
                <textarea rows={3} className={inputCls} placeholder={`description (${l.code})`} aria-label={`description (${l.code})`} value={tr[l.code]?.description || ''} onChange={(e) => setTrField(l.code, 'description', e.target.value)} />
              </div>
            </details>
          ))}
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <p className="text-sm font-bold" style={{ color: GOLD }}>{t('mediaTitle')}</p>
        <div className="flex flex-wrap gap-2">
          {fileBtn(t('mainPhoto'), 'image/*', (f) => upload(f, 'main'))}
          {fileBtn(t('extraPhoto'), 'image/*', (f) => upload(f, 'extra'))}
          {fileBtn(t('pano'), 'image/*', (f) => upload(f, 'pano'))}
          {fileBtn(t('pdf'), 'application/pdf', uploadContract)}
        </div>
        {form.image && (
          <div className="relative w-full max-w-xs">
            <img src={form.image} alt="" className="h-40 w-full rounded-lg object-cover" />
            <button type="button" onClick={() => set({ image: '' })} className="absolute left-1 top-1 rounded bg-black/70 px-2 text-sm text-foreground">✕</button>
          </div>
        )}
        {form.images.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {form.images.map((u, i) => (
              <div key={u + i} className="relative">
                <img src={u} alt="" className="h-20 w-28 rounded-lg object-cover" />
                <button type="button" onClick={() => set({ images: form.images.filter((_, j) => j !== i) })} className="absolute left-1 top-1 rounded bg-black/70 px-1.5 text-xs text-foreground">✕</button>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-3 text-xs">
          {form.vrUrl && <span className="text-green-400">{t('panoOk')} <button type="button" className="text-red-400" onClick={() => set({ vrUrl: '' })}>{t('removeLink')}</button></span>}
          {form.contractUrl && <span className="text-green-400">{t('contractOk')} <button type="button" className="text-red-400" onClick={() => set({ contractUrl: '' })}>{t('removeLink')}</button></span>}
        </div>
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">{t('manual')}</summary>
          <div className="mt-2 space-y-2">
            <input className={inputCls} placeholder={t('mainUrl')} aria-label={t('mainUrl')} value={form.image} onChange={(e) => set({ image: e.target.value })} />
            <input className={inputCls} placeholder={t('vrUrl')} aria-label={t('vrUrl')} value={form.vrUrl} onChange={(e) => set({ vrUrl: e.target.value })} />
          </div>
        </details>
      </div>

      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-foreground">
        {AMENITY_KEYS.map((k) => (
          <label key={k} className="flex items-center gap-1.5">
            <input type="checkbox" checked={!!form.amenities[k]} onChange={(e) => set({ amenities: { ...form.amenities, [k]: e.target.checked } })} />{t(`am_${k}` as Key)}
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-1.5 text-foreground"><input type="checkbox" checked={form.tokenized} onChange={(e) => set({ tokenized: e.target.checked })} />{t('c_tokenized')}</label>
        <label className="flex items-center gap-1.5 text-foreground"><input type="checkbox" checked={form.featured} onChange={(e) => set({ featured: e.target.checked })} />{t('c_featured')}</label>
        {!submit && <label className="flex items-center gap-1.5 text-foreground"><input type="checkbox" checked={form.hidden} onChange={(e) => set({ hidden: e.target.checked })} />{t('c_hidden')}</label>}
        <label className="flex items-center gap-1.5 text-foreground"><input type="checkbox" checked={form.shariah} onChange={(e) => set({ shariah: e.target.checked })} />{t('c_shariah')}</label>
      </div>

      {!submit && editing && <PropertyOwnerPanel propertyId={initial.id} />}

      <div className="mt-5 flex gap-2">
        <Btn onClick={save} disabled={saving || busy}>{saving ? t('saving') : editing ? t('saveEdit') : t('saveNew')}</Btn>
        <Btn kind="ghost" onClick={onCancel}>{t('cancel')}</Btn>
      </div>
    </Card>
  );
}
