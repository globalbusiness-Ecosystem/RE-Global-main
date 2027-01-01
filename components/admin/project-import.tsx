'use client';

import { useState } from 'react';
import { adminApi, Btn, Card, Field, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { UNIT_PROJECTS } from '@/lib/admin-panels-i18n';
import { formatNumber, formatMoney } from '@/lib/format';
import { batchCsv, CURRENCIES, MAX_CSV_CHARS, MAX_IMPORT_ROWS, type Unit } from '@/lib/project-units';
import { floorLabel, floorsOf, levelsOf } from '@/lib/project-structure';
import { SECTIONS, type Section } from '@/lib/property-control';
import { SECTION_NAMES } from '@/lib/project-page-labels';
import { UNIT_SUBTYPES, UNIT_TYPES, UNIT_TYPE_ICONS, UNIT_TYPE_NAMES, isSubtypeOf, type UnitType } from '@/lib/project-units-labels';
import type { AdminProject } from './project-levels';

type ImportRow = { line: number; code: string; unit: Unit | null; errors: string[]; action: 'create' | 'update' | 'skip' };
type Preview = { rows: ImportRow[]; created: number; updated: number; skipped: number };
type Key = keyof typeof UNIT_PROJECTS;
const API = '/api/admin/projects/import';

// Units come from a CSV file, or are generated: the same number of similar units on every floor of a range.
export default function ImportUnits({ project, say, onSaved, onClose }: { project: AdminProject; say: (e: unknown) => void; onSaved: () => void; onClose: () => void }) {
  const { lang, t } = useLabels(UNIT_PROJECTS);
  const fb = useFeedback();
  const [mode, setMode] = useState<'batch' | 'csv'>('batch');
  const [csv, setCsv] = useState('');
  const [hidden, setHidden] = useState(true);
  const [preview, setPreview] = useState<Preview | null>(null);
  // Once a preview is saved it cannot be confirmed again: a batch would get the next free numbers and double itself.
  const [written, setWritten] = useState(false);
  const [busy, setBusy] = useState(false);
  const [b, setB] = useState({
    building: project.buildings[0]?.code ?? '', from: 'G', to: 'G', type: 'commercial' as UnitType, subtype: '', perFloor: '10', start: '',
    area: '', price: '', currency: 'Pi', section: 'sale' as Section, bedrooms: '', bathrooms: '', payAmountPi: '', totalShares: '', downPct: '', months: '', extraPct: '',
  });
  const change = (patch: Partial<typeof b>) => { setB((cur) => ({ ...cur, ...patch })); setPreview(null); };

  const levels = levelsOf(project, b.building);
  const floors = levels ? floorsOf(levels) : [];
  const at = (code: string) => Math.max(0, floors.findIndex((f) => f.code === code));
  const range = floors.slice(Math.min(at(b.from), at(b.to)), Math.max(at(b.from), at(b.to)) + 1).map((f) => f.code);
  const perFloor = Math.max(0, Math.min(999, Math.floor(Number(b.perFloor)) || 0));
  const total = range.length * perFloor;
  // Numbers continue after the highest one on that floor, so a second batch never lands on the first.
  const nextNumber = (floor: string) => 1 + Math.max(0, ...project.tally.filter((x) => x.building === b.building && x.floor === floor).map((x) => x.last));

  const needsPay = b.currency !== 'Pi' && b.currency !== 'USD';
  const planned = ['sale', 'offplan', 'installment'].includes(b.section);
  const perToken = b.section === 'tokenized' && Number(b.price) > 0 && Number(b.totalShares) > 0 ? Number(b.price) / Number(b.totalShares) : 0;
  // A value of a field that is no longer shown is not sent.
  const text = () => (mode === 'csv' ? csv : batchCsv({ ...b, payAmountPi: needsPay ? b.payAmountPi : '', totalShares: b.section === 'tokenized' ? b.totalShares : '', months: planned ? b.months : '', floors: range, perFloor, start: Number(b.start) || null }, nextNumber));

  const send = async (confirm: boolean) => {
    if (mode === 'batch' && (total < 1 || total > MAX_IMPORT_ROWS)) { fb.notify('error', t('batchSize', { n: total, max: MAX_IMPORT_ROWS })); return; }
    setBusy(true);
    try {
      // A batch only creates: it never writes over a unit that already has that code.
      const d = await adminApi<Preview>(API, { method: 'POST', body: JSON.stringify({ projectId: project.id, csv: text(), confirm, hidden, createOnly: mode === 'batch' }) });
      setPreview(d);
      setWritten(confirm);
      if (confirm) {
        fb.notify('ok', t('done', { c: d.created, u: d.updated, s: d.skipped }));
        setCsv(''); // the same file is not sent twice by a second click
        onSaved();
      }
    } catch (e) { say(e); } finally { setBusy(false); }
  };

  const pick = async (file: File) => {
    setPreview(null);
    if (file.size > MAX_CSV_CHARS) return say(new Error('too_big'));
    setCsv(await file.text());
  };

  const field = (key: 'perFloor' | 'start' | 'area' | 'price' | 'bedrooms' | 'bathrooms' | 'payAmountPi' | 'totalShares' | 'downPct' | 'months' | 'extraPct', label: string) => (
    <Field label={label}><input className={inputCls} inputMode="decimal" value={b[key]} onChange={(e) => change({ [key]: e.target.value })} /></Field>
  );
  const select = (label: string, value: string, options: [string, string][], onChange: (v: string) => void) => (
    <Field label={label}>
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </Field>
  );
  const floorOptions = floors.map((f): [string, string] => [f.code, floorLabel(f.code, lang, f.custom)]);
  const ready = preview && !written ? preview.created + preview.updated : 0;
  const canSend = mode === 'csv' ? !!csv : total > 0;

  return (
    <Card title={`${project.name[lang]} · ${project.shortCode}`} right={<Btn small kind="ghost" onClick={onClose}>{t('cancel')}</Btn>}>
      <div className="space-y-3">
        <div className="flex gap-2">
          {(['batch', 'csv'] as const).map((m) => <Btn key={m} small kind={mode === m ? 'gold' : 'ghost'} onClick={() => { setMode(m); setPreview(null); }}>{t(`mode_${m}`)}</Btn>)}
        </div>

        {mode === 'batch' ? (
          <div className="grid gap-2 sm:grid-cols-3">
            {project.buildings.length > 0 && select(t('f_building'), b.building, project.buildings.map((x) => [x.code, x.name[lang]]), (building) => change({ building, from: 'G', to: 'G' }))}
            {select(t('floorFrom'), b.from, floorOptions, (from) => change({ from }))}
            {select(t('floorTo'), b.to, floorOptions, (to) => change({ to }))}
            {select(t('f_type'), b.type, UNIT_TYPES.map((u) => [u, `${UNIT_TYPE_ICONS[u]} ${UNIT_TYPE_NAMES[u][lang]}`]), (type) => change({ type: type as UnitType, subtype: '' }))}
            {select(t('f_subtype'), b.subtype, [['', t('noSubtype')], ...Object.entries(UNIT_SUBTYPES).filter(([k]) => isSubtypeOf(k, b.type)).map(([k, v]): [string, string] => [k, `${v.icon} ${v.name[lang]}`])], (subtype) => change({ subtype }))}
            {select(t('f_section'), b.section, SECTIONS.map((s) => [s, SECTION_NAMES[s][lang]]), (section) => change({ section: section as Section }))}
            {field('perFloor', t('perFloor'))}
            {field('start', t('startNumber'))}
            {field('area', t('c_area'))}
            {field('price', t('c_price'))}
            {select(t('f_currency'), b.currency, CURRENCIES.map((c) => [c, c]), (currency) => change({ currency }))}
            {needsPay && field('payAmountPi', t('f_pay'))}
            {b.section === 'tokenized' && field('totalShares', t('f_shares'))}
            {planned && field('downPct', t('f_down'))}
            {planned && field('months', t('f_months'))}
            {planned && field('extraPct', t('f_extra'))}
            {field('bedrooms', t('f_beds'))}
            {field('bathrooms', t('f_baths'))}
            {perToken > 0 && <p className="self-end text-xs text-muted-foreground">{t('tokenPrice', { p: formatMoney(perToken, b.currency, lang) })}</p>}
            {planned && <p className="text-xs text-muted-foreground sm:col-span-3">{t(project.installments.length ? 'planOptional' : 'planNeeded')}</p>}
            <p role="status" className="self-end text-sm font-bold text-foreground sm:col-span-3">{t('batchTotal', { n: formatNumber(total, lang), f: formatNumber(range.length, lang) })}</p>
          </div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">{t('csvHelp', { n: MAX_IMPORT_ROWS })}</p>
            <p className="text-xs text-muted-foreground">{t('csvTypes', { types: UNIT_TYPES.map((u) => `${u} (${UNIT_TYPE_NAMES[u][lang]})`).join(', ') })}</p>
            <p className="text-xs text-muted-foreground" dir="ltr">subtype: {Object.keys(UNIT_SUBTYPES).join(', ')}</p>
            {project.buildings.length > 0 && <p className="text-xs text-muted-foreground">{t('csvBuildings', { codes: project.buildings.map((x) => x.code).join(', ') })}</p>}
            <Field label={t('csvFile')}><input type="file" accept=".csv,text/csv" onChange={(e) => { const file = e.target.files?.[0]; if (file) pick(file); }} /></Field>
          </>
        )}

        <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />{t('hidden')}</label>
        <div className="flex flex-wrap gap-2">
          <Btn kind="ghost" disabled={busy || !canSend} onClick={() => send(false)}>{t('dryRun')}</Btn>
          <Btn disabled={busy || !canSend || !ready} onClick={() => send(true)}>{t('confirm', { n: ready })}</Btn>
        </div>
        {preview && (
          <>
            <p role="status" className="text-sm font-bold text-foreground">{t('summary', { c: preview.created, u: preview.updated, s: preview.skipped })}</p>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-start text-xs text-foreground">
                <thead><tr>{(['c_line', 'c_code', 'c_area', 'c_price', 'c_result'] as const).map((k) => <th key={k} className="p-1 text-start">{t(k)}</th>)}</tr></thead>
                <tbody>
                  {preview.rows.map((x) => (
                    <tr key={x.line} className="border-t border-border">
                      <td className="p-1">{x.line}</td>
                      <td className="p-1" dir="ltr">{x.code || '—'}</td>
                      <td className="p-1">{x.unit ? formatNumber(x.unit.areaSqm, lang) : '—'}</td>
                      <td className="p-1">{x.unit ? formatMoney(x.unit.price, x.unit.currency, lang) : '—'}</td>
                      <td className={`p-1 ${x.errors.length ? 'text-red-300' : 'text-green-300'}`}>
                        {x.errors.length ? x.errors.map((e) => t(`e_${e}` as Key)).join(' · ') : t(x.action === 'update' ? 'a_update' : 'a_create')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
