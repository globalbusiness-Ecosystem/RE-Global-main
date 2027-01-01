'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Badge, Btn, Card, Empty, Failure, inputCls, GOLD } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { PARTNERS, PROPS, UNIT_PROJECTS, typeLabel } from '@/lib/admin-panels-i18n';
import { SectionSwitch } from './section-switch';
import PropertyForm from './property-form';
import { formatMoney, formatNumber } from '@/lib/format';
import { sectionOfType, type Section } from '@/lib/property-control';
import { floorLabel } from '@/lib/project-structure';
import type { AdminProject } from './project-levels';

const PAGE = 20;
const API = '/api/admin/properties';
type Listing = Record<string, any>;

// The units of one project. Each is an ordinary listing, so the full edit and the section move are the ones every listing has.
export default function ProjectUnits({ project, onUnauthorized, onClose }: { project: AdminProject; onUnauthorized: () => void; onClose: () => void }) {
  const { lang, t } = useLabels(UNIT_PROJECTS);
  const { t: tp } = useLabels(PARTNERS);
  const { t: tq } = useLabels(PROPS);
  const fb = useFeedback();
  const [units, setUnits] = useState<Listing[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<Listing | null>(null);

  const load = useCallback(() => {
    adminApi<{ properties: Listing[] }>(API)
      .then((d) => {
        setUnits(d.properties.filter((p) => p.projectId === project.id).sort((a, b) => String(a.unitCode).localeCompare(String(b.unitCode), 'en', { numeric: true })));
        setError('');
      })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [project.id, onUnauthorized]);
  useEffect(load, [load]);

  const move = (id: string, section: Section) =>
    adminApi(`${API}?id=${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ move: section }) })
      .then(load)
      .catch((e) => {
        if (e instanceof UnauthorizedError) return onUnauthorized();
        const key = e?.message === 'has_sales' ? 'err_has_sales_move' : `err_${e?.message}`;
        fb.notify('error', key in PARTNERS ? tp(key as keyof typeof PARTNERS) : e.message);
      });

  if (editing) return <PropertyForm initial={editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />;

  const s = q.trim().toLowerCase();
  const list = (units ?? []).filter((u) => !s || String(u.unitCode).toLowerCase().includes(s));
  const floorName = (u: Listing) => floorLabel(String(u.floorCode ?? u.floor ?? ''), lang);

  return (
    <>
      <Card title={`${project.name[lang]} · ${t('units')} (${formatNumber(units?.length ?? 0, lang)})`} right={<Btn small kind="ghost" onClick={onClose}>{t('cancel')}</Btn>}>
        <input className={inputCls} placeholder={t('unitSearch')} aria-label={t('unitSearch')} value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
      </Card>
      {error && <Failure message={error} retry={load} />}
      {!units && !error && <Empty>{t('loading')}</Empty>}
      {units && list.length === 0 && <Empty>{t('noUnits')}</Empty>}
      {list.slice(0, shown).map((u) => (
        <div key={u.id} className={`rounded-2xl border border-border bg-card p-3 ${u.hidden ? 'opacity-60' : ''}`}>
          <p className="font-bold text-foreground" dir="ltr">{u.unitCode}</p>
          <p className="text-xs text-muted-foreground">
            {[u.building, floorName(u), `${formatNumber(u.areaSqm ?? u.area, lang)} m²`].filter(Boolean).join(' · ')} · <span style={{ color: GOLD }}>{formatMoney(u.price, u.currency, lang)}</span>
            {u.type === 'tokenized' && ` · ${t('tokensSold', { s: formatNumber(u.sharesSold ?? 0, lang), t: formatNumber(u.totalShares, lang) })}`}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <Badge tone="gold">{typeLabel(u.type, lang)}</Badge>
            <Badge tone={u.status === 'sold' ? 'red' : 'green'}>{`status_${u.status}` in PROPS ? tq(`status_${u.status}` as keyof typeof PROPS) : u.status}</Badge>
            {u.hidden && <Badge tone="red">{tq('bHidden')}</Badge>}
            <Btn small onClick={() => setEditing(u)}>{tp('fullEdit')}</Btn>
          </div>
          <SectionSwitch current={sectionOfType(u.type)} price={Number(u.price) || 0} currency={u.currency} onMove={(x) => move(u.id, x)} />
        </div>
      ))}
      {list.length > shown && <div className="text-center"><Btn kind="ghost" onClick={() => setShown(shown + PAGE)}>{tq('more', { n: list.length - shown })}</Btn></div>}
    </>
  );
}
