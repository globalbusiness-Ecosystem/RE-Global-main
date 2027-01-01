'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Badge, Btn, Card, Empty, Failure } from './admin-ui';
import { useLabels } from './admin-lang';
import { useFeedback } from './admin-feedback';
import { UNIT_PROJECTS } from '@/lib/admin-panels-i18n';
import { formatNumber } from '@/lib/format';
import { countCapacity } from '@/lib/project-structure';
import ProjectForm from './project-form';
import ImportUnits from './project-import';
import ProjectUnits from './project-units-list';
import type { AdminProject } from './project-levels';

type Key = keyof typeof UNIT_PROJECTS;
const API = '/api/admin/projects';

export default function ProjectsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(UNIT_PROJECTS);
  const fb = useFeedback();
  const [items, setItems] = useState<AdminProject[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<AdminProject | null | undefined>(undefined); // undefined = closed, null = new
  const [importing, setImporting] = useState('');
  const [listing, setListing] = useState('');

  const say = useCallback((e: unknown) => {
    if (e instanceof UnauthorizedError) return onUnauthorized();
    const m = e instanceof Error ? e.message : '';
    const key = `err_${m}`;
    fb.notify('error', key in UNIT_PROJECTS ? t(key as Key) : m);
  }, [onUnauthorized, fb, t]);

  const load = useCallback(() => {
    adminApi<{ projects: AdminProject[] }>(API)
      .then((d) => { setItems(d.projects); setError(''); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setError(e.message)));
  }, [onUnauthorized]);
  useEffect(load, [load]);

  const setVisible = async (p: AdminProject, publish: boolean) => {
    if (!(await fb.confirm({ title: t(publish ? 'publishAsk' : 'unpublishAsk', { name: p.name[lang] }), danger: !publish })).ok) return;
    setBusy(true);
    try {
      const d = await adminApi<{ changed: number; blocked: unknown[] }>(API, { method: 'PUT', body: JSON.stringify({ id: p.id, action: publish ? 'publish' : 'unpublish' }) });
      fb.notify('ok', publish ? t('published', { n: d.changed, b: d.blocked.length }) : t('unpublished', { n: d.changed }));
      load();
    } catch (e) { say(e); } finally { setBusy(false); }
  };

  const sync = async (p: AdminProject) => {
    if (!(await fb.confirm({ title: t('syncAsk', { name: p.name[lang] }) })).ok) return;
    setBusy(true);
    try {
      const d = await adminApi<{ changed: number; skipped: number }>(API, { method: 'PUT', body: JSON.stringify({ id: p.id, action: 'sync' }) });
      fb.notify('ok', t('synced', { n: d.changed, s: d.skipped }));
      load();
    } catch (e) { say(e); } finally { setBusy(false); }
  };

  const copyLink = (id: string) => {
    const url = `${window.location.origin}/projects/${id}`;
    navigator.clipboard.writeText(url).then(() => fb.notify('ok', t('copied')), () => fb.notify('error', url));
  };

  if (editing !== undefined) return <ProjectForm initial={editing} say={say} onClose={() => { setEditing(undefined); load(); }} />;
  const listed = items?.find((p) => p.id === listing);
  if (listed) return <ProjectUnits project={listed} onUnauthorized={onUnauthorized} onClose={() => { setListing(''); load(); }} />;
  const target = items?.find((p) => p.id === importing);
  if (target) return <ImportUnits project={target} say={say} onSaved={load} onClose={() => { setImporting(''); load(); }} />;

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
          {p.capacity.length > 0 && (() => {
            const c = countCapacity(p.capacity, p.tally).total;
            return <p className="text-xs text-muted-foreground">{t('capLine', { p: formatNumber(c.planned, lang), a: formatNumber(c.added, lang), r: formatNumber(c.remaining, lang) })}</p>;
          })()}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone={p.status === 'approved' ? 'green' : p.status === 'hidden' ? 'red' : 'gold'}>{t(`st_${p.status}` as Key)}</Badge>
            <Btn small onClick={() => setImporting(p.id)}>{t('import')}</Btn>
            {p.units > 0 && <Btn small onClick={() => setListing(p.id)}>{t('units')}</Btn>}
            <Btn small kind="ghost" onClick={() => setEditing(p)}>{t('edit')}</Btn>
            {p.units > 0 && <Btn small kind="ghost" disabled={busy} onClick={() => sync(p)}>{t('sync')}</Btn>}
            {p.status === 'approved' && <Btn small kind="ghost" onClick={() => copyLink(p.id)}>{t('copyLink')}</Btn>}
            <Btn small kind="ghost" disabled={busy} onClick={() => setVisible(p, true)}>{t('publish')}</Btn>
            {p.status === 'approved' && <Btn small kind="danger" disabled={busy} onClick={() => setVisible(p, false)}>{t('unpublish')}</Btn>}
          </div>
        </div>
      ))}
    </>
  );
}
