'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Badge, Empty, inputCls, GOLD } from './admin-ui';
import { useLabels } from './admin-lang';
import { PROPS, TYPE_NAMES, typeLabel } from '@/lib/admin-panels-i18n';
import PropertyForm from './property-form';
import DisplaySettings from './display-settings';
import ToursSettings from './tours-settings';
import BrandingSettings from './branding-settings';
import AppIconSettings from './app-icon-settings';
import LockImageSettings from './lock-image-settings';
import HomeFeaturesSettings from './home-features-settings';
import AnnouncementsSettings from './announcements-settings';
import SubTabs from './sub-tabs';
import { listingGaps, hasCriticalGap, CRITICAL_GAPS } from '@/lib/listing-quality';

const PAGE = 20;
type Key = keyof typeof PROPS;
const isKey = (k: string): k is Key => k in PROPS;

export default function PropertiesTab({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(PROPS);
  const [items, setItems] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [view, setView] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<any | null | undefined>(undefined); // undefined = closed, null = new

  const fail = useCallback((e: any) => (e instanceof UnauthorizedError ? onUnauthorized() : alert('❌ ' + e.message)), [onUnauthorized]);

  const load = useCallback(() => {
    adminApi<{ properties: any[] }>('/api/admin/properties')
      .then((d) => { setItems(d.properties); setError(''); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(load, [load]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (items || []).filter((p) => {
      if (type !== 'all' && p.type !== type) return false;
      if (view === 'hidden' && p.hidden !== true) return false;
      if (view === 'visible' && p.hidden === true) return false;
      if (view === 'featured' && p.featured !== true) return false;
      if (view === 'sold' && p.status !== 'sold') return false;
      if (view === 'incomplete' && !hasCriticalGap(listingGaps(p))) return false;
      return !s || [p.title, p.location, p.id].some((v) => String(v || '').toLowerCase().includes(s));
    });
  }, [items, q, type, view]);

  const patch = (id: string, p: Record<string, unknown>) =>
    adminApi('/api/admin/properties?id=' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ patch: p }) })
      .then(() => setItems((cur) => (cur || []).map((x) => (x.id === id ? { ...x, ...p } : x))))
      .catch(fail);

  const remove = (p: any) => {
    if (!confirm(t('delAsk', { title: p.title }))) return;
    adminApi('/api/admin/properties?id=' + encodeURIComponent(p.id), { method: 'DELETE' })
      .then(() => setItems((cur) => (cur || []).filter((x) => x.id !== p.id)))
      .catch(fail);
  };

  if (editing !== undefined) {
    return <PropertyForm initial={editing} onCancel={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); load(); }} />;
  }

  return (
    <SubTabs
      storeKey="properties"
      tabs={[
        {
          id: 'list', icon: '🏠', label: 'العقارات',
          render: () => (
            <>
      <Card title={t('title', { n: items?.length ?? '…' })} right={<Btn small onClick={() => setEditing(null)}>{t('newBtn')}</Btn>}>
        <div className="grid gap-2 sm:grid-cols-3">
          <input className={inputCls} placeholder={t('searchPh')} aria-label={t('searchAria')} value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
          <select aria-label={t('typeAria')} className={inputCls} value={type} onChange={(e) => { setType(e.target.value); setShown(PAGE); }}>
            <option value="all">{t('allTypes')}</option>
            {Object.keys(TYPE_NAMES).map((v) => <option key={v} value={v}>{typeLabel(v, lang)}</option>)}
          </select>
          <select aria-label={t('statusAria')} className={inputCls} value={view} onChange={(e) => { setView(e.target.value); setShown(PAGE); }}>
            <option value="all">{t('v_all')}</option><option value="visible">{t('v_visible')}</option><option value="hidden">{t('v_hidden')}</option>
            <option value="featured">{t('v_featured')}</option><option value="sold">{t('v_sold')}</option><option value="incomplete">{t('v_incomplete')}</option>
          </select>
        </div>
      </Card>

      {error && <Empty>❌ {error}</Empty>}
      {!items && !error && <Empty>{t('loading')}</Empty>}
      {items && filtered.length === 0 && <Empty>{items.length === 0 ? t('none') : t('noMatch')}</Empty>}

      {filtered.slice(0, shown).map((p) => (
        <div key={p.id} className={`flex gap-3 rounded-2xl border border-border bg-card p-3 ${p.hidden ? 'opacity-60' : ''}`}>
          {p.image ? <img src={p.image} alt="" className="h-20 w-24 shrink-0 rounded-lg object-cover" /> : <div className="flex h-20 w-24 shrink-0 items-center justify-center rounded-lg bg-muted text-2xl">🏠</div>}
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold text-foreground">{p.title}</p>
            <p className="truncate text-xs text-muted-foreground">{p.location} · <span style={{ color: GOLD }}>{p.price} {p.currency}</span></p>
            <div className="mt-1 flex flex-wrap gap-1">
              <Badge tone="gold">{typeLabel(p.type, lang)}</Badge>
              <Badge tone={p.status === 'sold' ? 'red' : 'green'}>{isKey(`status_${p.status}`) ? t(`status_${p.status}` as Key) : p.status}</Badge>
              {p.featured && <Badge tone="gold">{t('bFeatured')}</Badge>}
              {p.hidden && <Badge tone="red">{t('bHidden')}</Badge>}
              {p.tokenized && <Badge tone="blue">Tokenized</Badge>}
              {p.vrUrl && <Badge tone="blue">🥽 VR</Badge>}
              {p.contractUrl && <Badge>{t('bContract')}</Badge>}
              {listingGaps(p).map((g) => <Badge key={g} tone={CRITICAL_GAPS.includes(g) ? 'red' : undefined}>{t(`gap_${g}` as Key)}</Badge>)}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Btn small kind="ghost" onClick={() => setEditing(p)}>{t('edit')}</Btn>
              <Btn small kind="ghost" onClick={() => patch(p.id, { featured: !p.featured })}>{p.featured ? t('unfeature') : t('feature')}</Btn>
              <Btn small kind="ghost" onClick={() => patch(p.id, { hidden: !p.hidden })}>{p.hidden ? t('show') : t('hide')}</Btn>
              <Btn small kind="ghost" onClick={() => patch(p.id, { status: p.status === 'sold' ? 'available' : 'sold' })}>{p.status === 'sold' ? t('setAvail') : t('setSold')}</Btn>
              <Btn small kind="danger" onClick={() => remove(p)}>{t('del')}</Btn>
            </div>
          </div>
        </div>
      ))}
      {filtered.length > shown && <div className="text-center"><Btn kind="ghost" onClick={() => setShown(shown + PAGE)}>{t('more', { n: filtered.length - shown })}</Btn></div>}
            </>
          ),
        },
        { id: 'display', icon: '⚙️', label: 'إعدادات العرض', render: () => (<><DisplaySettings onUnauthorized={onUnauthorized} /><div className="mt-4"><ToursSettings onUnauthorized={onUnauthorized} /></div></>) },
        { id: 'announcements', icon: '📣', label: 'الإعلانات والفيديو', render: () => <AnnouncementsSettings onUnauthorized={onUnauthorized} /> },
        { id: 'homefeatures', icon: '✨', label: 'شريط الرئيسية', render: () => <HomeFeaturesSettings onUnauthorized={onUnauthorized} /> },
        { id: 'branding', icon: '🎨', label: 'اللوجو', render: () => (<><BrandingSettings onUnauthorized={onUnauthorized} /><div className="mt-4"><AppIconSettings onUnauthorized={onUnauthorized} /></div><div className="mt-4"><LockImageSettings onUnauthorized={onUnauthorized} /></div></>) },
      ]}
    />
  );
}
