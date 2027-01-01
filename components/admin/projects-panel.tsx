'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Badge, Btn, Card, Empty, Failure, Field, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { UNIT_PROJECTS } from '@/lib/admin-panels-i18n';
import { COUNTRIES } from '@/lib/legal-profiles';
import { formatNumber, formatMoney } from '@/lib/format';
import { MAX_CSV_CHARS, MAX_IMPORT_ROWS, type Unit } from '@/lib/project-units';
import { UNIT_TYPES, UNIT_TYPE_NAMES, type Row } from '@/lib/project-units-labels';

type Project = {
  id: string; shortCode: string; name: Row; country: string; city: string; address: string; floors: number; basements: number; description: string;
  images: string[]; owner: string; status: string; units: number; visible: number; sold: number;
};
type ImportRow = { line: number; code: string; unit: Unit | null; errors: string[]; action: 'create' | 'update' | 'skip' };
type Preview = { rows: ImportRow[]; created: number; updated: number; skipped: number };
type Key = keyof typeof UNIT_PROJECTS;
const LANGS = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;
const API = '/api/admin/projects';

export default function ProjectsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(UNIT_PROJECTS);
  const fb = useFeedback();
  const [items, setItems] = useState<Project[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Project | null | undefined>(undefined); // undefined = closed, null = new
  const [importing, setImporting] = useState<Project | null>(null);

  const say = useCallback((e: unknown) => {
    if (e instanceof UnauthorizedError) return onUnauthorized();
    const m = e instanceof Error ? e.message : '';
    const key = `err_${m}`;
    fb.notify('error', key in UNIT_PROJECTS ? t(key as Key) : m);
  }, [onUnauthorized, fb, t]);

  const load = useCallback(() => {
    adminApi<{ projects: Project[] }>(API)
      .then((d) => { setItems(d.projects); setError(''); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(load, [load]);

  const setVisible = async (p: Project, publish: boolean) => {
    if (!(await fb.confirm({ title: t(publish ? 'publishAsk' : 'unpublishAsk', { name: p.name[lang] }), danger: !publish })).ok) return;
    setBusy(true);
    try {
      const d = await adminApi<{ changed: number; blocked: unknown[] }>(API, { method: 'PUT', body: JSON.stringify({ id: p.id, action: publish ? 'publish' : 'unpublish' }) });
      fb.notify('ok', publish ? t('published', { n: d.changed, b: d.blocked.length }) : t('unpublished', { n: d.changed }));
      load();
    } catch (e) { say(e); } finally { setBusy(false); }
  };

  const copyLink = (id: string) => {
    const url = `${window.location.origin}/projects/${id}`;
    navigator.clipboard.writeText(url).then(() => fb.notify('ok', t('copied')), () => fb.notify('error', url));
  };

  if (editing !== undefined) return <ProjectForm initial={editing} say={say} onClose={() => { setEditing(undefined); load(); }} />;
  if (importing) return <ImportUnits project={importing} say={say} onClose={() => { setImporting(null); load(); }} />;

  return (
    <>
      <Card title={t('title', { n: items?.length ?? '…' })} right={<Btn small onClick={() => setEditing(null)}>{t('newProject')}</Btn>}>
        {error && <Failure message={error} retry={load} />}
        {!items && !error && <Empty>{t('loading')}</Empty>}
        {items?.length === 0 && <Empty>{t('none')}</Empty>}
      </Card>
      {items?.map((p) => (
        <div key={p.id} className="rounded-2xl border border-border bg-card p-3">
          <p className="font-bold text-foreground">{p.name[lang]} <span dir="ltr" className="text-xs text-muted-foreground">{p.shortCode}</span></p>
          <p className="text-xs text-muted-foreground">{p.owner === 'admin' ? t('platform') : `@${p.owner}`} · {t('counts', { n: formatNumber(p.units, lang), v: formatNumber(p.visible, lang), s: formatNumber(p.sold, lang) })}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone={p.status === 'approved' ? 'green' : p.status === 'hidden' ? 'red' : 'gold'}>{t(`st_${p.status}` as Key)}</Badge>
            <Btn small onClick={() => setImporting(p)}>{t('import')}</Btn>
            <Btn small kind="ghost" onClick={() => setEditing(p)}>{t('edit')}</Btn>
            {p.status === 'approved' && <Btn small kind="ghost" onClick={() => copyLink(p.id)}>{t('copyLink')}</Btn>}
            <Btn small kind="ghost" disabled={busy} onClick={() => setVisible(p, true)}>{t('publish')}</Btn>
            {p.status === 'approved' && <Btn small kind="danger" disabled={busy} onClick={() => setVisible(p, false)}>{t('unpublish')}</Btn>}
          </div>
        </div>
      ))}
    </>
  );
}

function ProjectForm({ initial, say, onClose }: { initial: Project | null; say: (e: unknown) => void; onClose: () => void }) {
  const { lang, t } = useLabels(UNIT_PROJECTS);
  const fb = useFeedback();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(() => ({
    shortCode: initial?.shortCode ?? '', name: { ...(initial?.name ?? {}) } as Partial<Row>, country: initial?.country ?? 'EG', city: initial?.city ?? '',
    address: initial?.address ?? '', floors: String(initial?.floors ?? ''), basements: String(initial?.basements ?? 0), description: initial?.description ?? '', images: initial?.images ?? [], owner: '',
  }));
  const set = (patch: Partial<typeof f>) => setF((cur) => ({ ...cur, ...patch }));

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const d = await adminApi<{ url: string }>('/api/admin/upload-image', { method: 'POST', body: fd });
      setF((cur) => ({ ...cur, images: [...cur.images, d.url] }));
    } catch (e) { say(e); } finally { setBusy(false); }
  };

  const save = async () => {
    setBusy(true);
    try {
      const body = JSON.stringify({ ...f, floors: f.floors === '' ? -1 : Number(f.floors), basements: Number(f.basements || 0) });
      await adminApi(initial ? `${API}?id=${encodeURIComponent(initial.id)}` : API, { method: initial ? 'PATCH' : 'POST', body });
      fb.notify('ok', t('saved'));
      onClose();
    } catch (e) { say(e); } finally { setBusy(false); }
  };

  const input = (key: 'shortCode' | 'city' | 'address' | 'floors' | 'basements' | 'owner') => (
    <Field label={t(`f_${key}`)}>
      <input className={inputCls} value={f[key]} inputMode={key === 'floors' || key === 'basements' ? 'numeric' : undefined} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  );

  return (
    <Card>
      <div className="space-y-3">
        {!initial && input('shortCode')}
        <div className="grid gap-2 sm:grid-cols-2">
          {LANGS.map((l) => (
            <Field key={l} label={t('f_name', { lang: l })}>
              <input className={inputCls} dir="auto" value={f.name[l] ?? ''} onChange={(e) => set({ name: { ...f.name, [l]: e.target.value } })} />
            </Field>
          ))}
        </div>
        <Field label={t('f_country')}>
          <select className={inputCls} value={f.country} onChange={(e) => set({ country: e.target.value })}>
            {Object.entries(COUNTRIES).map(([code, c]) => <option key={code} value={code}>{c[lang]}</option>)}
          </select>
        </Field>
        {input('city')}
        {input('address')}
        {input('floors')}
        {input('basements')}
        <Field label={t('f_description')}><textarea className={inputCls} dir="auto" rows={4} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
        <div className="flex flex-wrap gap-2">
          {f.images.map((u, i) => (
            <div key={u} className="text-center">
              <img src={u} alt="" className="h-20 w-24 rounded-lg object-cover" />
              <Btn small kind="ghost" onClick={() => set({ images: f.images.filter((x) => x !== u) })}>{t('removeImage', { n: i + 1 })}</Btn>
            </div>
          ))}
        </div>
        <Field label={t('addImage')}>
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(file); e.target.value = ''; }} />
        </Field>
        {!initial && input('owner')}
        <div className="flex gap-2">
          <Btn onClick={save} disabled={busy}>{t('save')}</Btn>
          <Btn kind="ghost" onClick={onClose}>{t('cancel')}</Btn>
        </div>
      </div>
    </Card>
  );
}

function ImportUnits({ project, say, onClose }: { project: Project; say: (e: unknown) => void; onClose: () => void }) {
  const { lang, t } = useLabels(UNIT_PROJECTS);
  const fb = useFeedback();
  const [csv, setCsv] = useState('');
  const [hidden, setHidden] = useState(true);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (confirm: boolean) => {
    setBusy(true);
    try {
      const d = await adminApi<Preview>(`${API}/import`, { method: 'POST', body: JSON.stringify({ projectId: project.id, csv, confirm, hidden }) });
      setPreview(d);
      if (confirm) {
        fb.notify('ok', t('done', { c: d.created, u: d.updated, s: d.skipped }));
        setCsv(''); // the same file is not sent twice by a second click
      }
    } catch (e) { say(e); } finally { setBusy(false); }
  };

  const pick = async (file: File) => {
    setPreview(null);
    if (file.size > MAX_CSV_CHARS) return say(new Error('too_big'));
    setCsv(await file.text());
  };

  const ready = preview ? preview.created + preview.updated : 0;
  return (
    <Card title={`${project.name[lang]} · ${project.shortCode}`} right={<Btn small kind="ghost" onClick={onClose}>{t('cancel')}</Btn>}>
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">{t('csvHelp', { n: MAX_IMPORT_ROWS })}</p>
        <p className="text-xs text-muted-foreground">{t('csvTypes', { types: UNIT_TYPES.map((u) => `${u} (${UNIT_TYPE_NAMES[u][lang]})`).join(', ') })}</p>
        <Field label={t('csvFile')}><input type="file" accept=".csv,text/csv" onChange={(e) => { const file = e.target.files?.[0]; if (file) pick(file); }} /></Field>
        <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />{t('hidden')}</label>
        <div className="flex flex-wrap gap-2">
          <Btn kind="ghost" disabled={busy || !csv} onClick={() => send(false)}>{t('dryRun')}</Btn>
          <Btn disabled={busy || !csv || !ready} onClick={() => send(true)}>{t('confirm', { n: ready })}</Btn>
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
