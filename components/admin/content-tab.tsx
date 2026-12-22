'use client';

import { useCallback, useEffect, useState } from 'react';
import TextsEditor from './texts-editor';
import AnnouncementsSettings from './announcements-settings';
import HomeFeaturesSettings from './home-features-settings';
import BrandingSettings from './branding-settings';
import AppIconSettings from './app-icon-settings';
import LockImageSettings from './lock-image-settings';
import LegalSettings from './legal-settings';
import ContractTermsPanel from './contract-terms-panel';
import AboutSettingsPanel from './about-settings';
import FounderSettings from './founder-settings';
import BadgeSettings from './badge-settings';
import BadgeOverrides from './badge-overrides';
import CelebrationSettings from './celebration-settings';
import RewardsSettings from './rewards-settings';
import RewardsLeaderboard from './rewards-leaderboard';
import SubTabs from './sub-tabs';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Empty, Field, inputCls, GOLD } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { CONTENT } from '@/lib/admin-panels-i18n';

type Kind = 'banners' | 'partners';
type Key = keyof typeof CONTENT;
type FieldDef = { k: string; label: Key; type?: 'text' | 'textarea' | 'number' | 'image' | 'select'; opts?: string[] };

const PAGES = ['', 'buy', 'rent', 'hotel', 'invest', 'tokenized', 'abroad', 'offplan', 'map', 'partners'];
const pageKey = (p: string): Key => (p === '' ? 'pg_none' : (`pg_${p}` as Key));

const CONFIG: Record<Kind, { title: Key; hint: Key; empty: Key; fields: FieldDef[]; nameKey: string; imgKey: string }> = {
  banners: {
    title: 'b_title',
    hint: 'b_hint',
    empty: 'b_empty',
    nameKey: 'title', imgKey: 'image',
    fields: [
      { k: 'title', label: 'bf_title' }, { k: 'titleAr', label: 'bf_titleAr' },
      { k: 'subtitle', label: 'bf_sub', type: 'textarea' }, { k: 'subtitleAr', label: 'bf_subAr', type: 'textarea' },
      { k: 'image', label: 'bf_image', type: 'image' },
      { k: 'buttonLabel', label: 'bf_btn' }, { k: 'buttonLabelAr', label: 'bf_btnAr' },
      { k: 'link', label: 'bf_link', type: 'select', opts: PAGES },
      { k: 'order', label: 'bf_order', type: 'number' },
    ],
  },
  partners: {
    title: 'p_title',
    hint: 'p_hint',
    empty: 'p_empty',
    nameKey: 'name', imgKey: 'logo',
    fields: [
      { k: 'name', label: 'pf_name' }, { k: 'nameAr', label: 'pf_nameAr' },
      { k: 'description', label: 'pf_desc', type: 'textarea' }, { k: 'descriptionAr', label: 'pf_descAr', type: 'textarea' },
      { k: 'logo', label: 'pf_logo', type: 'image' },
      { k: 'contact', label: 'pf_contact' }, { k: 'website', label: 'pf_website' },
      { k: 'order', label: 'bf_order', type: 'number' },
    ],
  },
};

// Shrinks a photo in the browser so it uploads fast on mobile data.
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

function ItemForm({ kind, initial, onSaved, onCancel, fail }: { kind: Kind; initial: any | null; onSaved: () => void; onCancel: () => void; fail: (e: any) => void }) {
  const { t } = useLabels(CONTENT);
  const fb = useFeedback();
  const cfg = CONFIG[kind];
  const editing = !!initial?.id;
  const [form, setForm] = useState<Record<string, any>>(() => ({ active: true, order: 0, link: '', ...(initial || {}) }));
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));

  const upload = async (key: string, file: File) => {
    setBusy(true);
    try {
      let blob = await shrink(file, t('imgRead'), 1600);
      if (blob.size > 3.8 * 1024 * 1024) blob = await shrink(file, t('imgRead'), 1200);
      const fd = new FormData();
      fd.append('file', new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
      const d = await adminApi<{ url: string }>('/api/admin/upload-image', { method: 'POST', body: fd });
      set(key, d.url);
    } catch (e) {
      if (e instanceof UnauthorizedError) fail(e); else fb.notify('error', '❌ ' + ((e instanceof Error && e.message) || t('uploadFail')));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!String(form[cfg.nameKey] || '').trim()) { fb.notify('error', kind === 'banners' ? t('needBanner') : t('needPartner')); return; }
    setBusy(true);
    try {
      const body = JSON.stringify({ ...form, kind, order: Number(form.order) || 0 });
      await adminApi(editing ? `/api/admin/content?id=${encodeURIComponent(initial.id)}` : '/api/admin/content', { method: editing ? 'PATCH' : 'POST', body });
      onSaved();
    } catch (e: any) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={editing ? t('formEdit') : t('formNew')} right={<Btn kind="ghost" small onClick={onCancel}>{t('cancel')}</Btn>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {cfg.fields.map((f) => (
          <div key={f.k} className={f.type === 'textarea' || f.type === 'image' ? 'sm:col-span-2' : ''}>
            <Field label={t(f.label)}>
              {f.type === 'textarea' ? (
                <textarea rows={3} className={inputCls} value={form[f.k] || ''} onChange={(e) => set(f.k, e.target.value)} />
              ) : f.type === 'select' ? (
                <select className={inputCls} value={form[f.k] ?? ''} onChange={(e) => set(f.k, e.target.value)}>
                  {(f.opts || []).map((v) => <option key={v} value={v}>{t(pageKey(v))}</option>)}
                </select>
              ) : f.type === 'image' ? (
                <div className="flex items-center gap-3">
                  {form[f.k] && <img src={form[f.k]} alt="" className="h-20 w-32 rounded-lg object-cover" />}
                  <label className="cursor-pointer rounded-lg border border-border px-3 py-2 text-sm text-foreground hover:bg-muted">
                    {busy ? t('uploading') : form[f.k] ? t('changeImg') : t('uploadImg')}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={busy}
                      onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(f.k, file); e.target.value = ''; }} />
                  </label>
                  {form[f.k] && <Btn small kind="ghost" onClick={() => set(f.k, '')}>{t('removeImg')}</Btn>}
                </div>
              ) : (
                <input type={f.type === 'number' ? 'number' : 'text'} className={inputCls} value={form[f.k] ?? ''} onChange={(e) => set(f.k, e.target.value)} />
              )}
            </Field>
          </div>
        ))}
        <label className="flex items-center gap-2 text-sm text-foreground sm:col-span-2">
          <input type="checkbox" checked={form.active !== false} onChange={(e) => set('active', e.target.checked)} /> {t('visible')}
        </label>
      </div>
      <div className="mt-4 flex gap-2">
        <Btn onClick={save} disabled={busy}>{busy ? '...' : t('save')}</Btn>
        <Btn kind="ghost" onClick={onCancel}>{t('cancel')}</Btn>
      </div>
    </Card>
  );
}

function Manager({ kind, onUnauthorized }: { kind: Kind; onUnauthorized: () => void }) {
  const { t } = useLabels(CONTENT);
  const fb = useFeedback();
  const cfg = CONFIG[kind];
  const [items, setItems] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<any | null | undefined>(undefined);

  const fail = useCallback((e: unknown) => (e instanceof UnauthorizedError ? onUnauthorized() : fb.notify('error', '❌ ' + (e instanceof Error ? e.message : ''))), [onUnauthorized, fb]);
  const load = useCallback(() => {
    setItems(null);
    adminApi<{ items: any[] }>(`/api/admin/content?kind=${kind}`)
      .then((d) => { setItems(d.items); setError(''); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [kind, onUnauthorized]);
  useEffect(load, [load]);

  const toggle = (it: any) =>
    adminApi(`/api/admin/content?id=${encodeURIComponent(it.id)}`, { method: 'PATCH', body: JSON.stringify({ kind, patch: { active: !(it.active !== false) } }) }).then(load).catch(fail);
  const remove = async (it: any) => {
    if (!(await fb.confirm({ title: t('delAsk'), danger: true })).ok) return;
    adminApi(`/api/admin/content?kind=${kind}&id=${encodeURIComponent(it.id)}`, { method: 'DELETE' }).then(load).catch(fail);
  };

  if (editing !== undefined) {
    return <ItemForm kind={kind} initial={editing} fail={fail} onCancel={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); load(); }} />;
  }

  return (
    <div className="space-y-3">
      <Card title={t(cfg.title)} right={<Btn small onClick={() => setEditing(null)}>{t('newBtn')}</Btn>}>
        <p className="text-xs text-muted-foreground">{t(cfg.hint)}</p>
      </Card>
      {error && <Empty>❌ {error}</Empty>}
      {!items && !error && <Empty>{t('loading')}</Empty>}
      {items && items.length === 0 && <Empty>{t(cfg.empty)}</Empty>}
      {items?.map((it) => (
        <div key={it.id} className={`flex gap-3 rounded-2xl border border-border bg-card p-3 ${it.active === false ? 'opacity-60' : ''}`}>
          {it[cfg.imgKey] ? <img src={it[cfg.imgKey]} alt="" className="h-20 w-28 shrink-0 rounded-lg object-cover" /> : <div className="flex h-20 w-28 shrink-0 items-center justify-center rounded-lg bg-muted text-2xl">🖼️</div>}
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold text-foreground">{it[cfg.nameKey]}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              <Badge tone="gold">{t('orderBadge', { n: it.order ?? 0 })}</Badge>
              {it.active === false ? <Badge tone="red">{t('hidden')}</Badge> : <Badge tone="green">{t('shown')}</Badge>}
              {kind === 'banners' && it.link && <Badge tone="blue">→ {PAGES.includes(it.link) ? t(pageKey(it.link)) : it.link}</Badge>}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Btn small kind="ghost" onClick={() => setEditing(it)}>{t('edit')}</Btn>
              <Btn small kind="ghost" onClick={() => toggle(it)}>{it.active === false ? t('show') : t('hide')}</Btn>
              <Btn small kind="danger" onClick={() => remove(it)}>{t('del')}</Btn>
            </div>
          </div>
        </div>
      ))}
      <p className="text-center text-[11px]" style={{ color: GOLD }}>{t('foot')}</p>
    </div>
  );
}

export default function ContentTab({ onUnauthorized }: { onUnauthorized: () => void }) {
  const u = onUnauthorized;
  return (
    <SubTabs
      storeKey="content"
      tabs={[
        { id: 'banners', icon: '🖼️', label: 'بانرات الصفحة الرئيسية', group: 'pages', render: () => <Manager key="banners" kind="banners" onUnauthorized={u} /> },
        { id: 'announcements', icon: '📣', label: 'الإعلانات والفيديو', group: 'pages', render: () => <AnnouncementsSettings onUnauthorized={u} /> },
        { id: 'homefeatures', icon: '✨', label: 'شريط الرئيسية', group: 'pages', render: () => <HomeFeaturesSettings onUnauthorized={u} /> },
        { id: 'texts', icon: '✍️', label: 'نصوص الصفحات', group: 'pages', render: () => <TextsEditor onUnauthorized={u} /> },
        { id: 'about', icon: 'ℹ️', label: 'نبذة عنا', group: 'pages', render: () => (<><AboutSettingsPanel onUnauthorized={u} /><FounderSettings onUnauthorized={u} /><TextsEditor key="about-texts" initialPage="about" onUnauthorized={u} /></>) },
        { id: 'partners', icon: '🤝', label: 'الشركاء', group: 'pages', render: () => <Manager key="partners" kind="partners" onUnauthorized={u} /> },
        { id: 'branding', icon: '🎨', label: 'اللوجو', group: 'brand', render: () => (<><BrandingSettings onUnauthorized={u} /><div className="mt-4"><AppIconSettings onUnauthorized={u} /></div><div className="mt-4"><LockImageSettings onUnauthorized={u} /></div></>) },
        { id: 'legal', icon: '⚖️', label: 'القانون وبنود العقد', group: 'rules', render: () => (<><LegalSettings onUnauthorized={u} /><ContractTermsPanel onUnauthorized={u} /></>) },
        { id: 'rewards', icon: '🎁', label: 'المكافآت', group: 'rules', render: () => (<><RewardsSettings onUnauthorized={u} /><BadgeSettings onUnauthorized={u} /><BadgeOverrides onUnauthorized={u} /><CelebrationSettings onUnauthorized={u} /><RewardsLeaderboard onUnauthorized={u} /></>) },
      ]}
    />
  );
}
