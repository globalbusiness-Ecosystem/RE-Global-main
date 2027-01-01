'use client';

import { Btn, Stat, inputCls, GOLD } from './admin-ui';
import { useLabels } from './admin-lang';
import { UNIT_PROJECTS } from '@/lib/admin-panels-i18n';
import { countCapacity, floorLabel, type Tally } from '@/lib/project-structure';
import { UNIT_TYPES, UNIT_TYPE_ICONS, UNIT_TYPE_NAMES, type UnitType } from '@/lib/project-units-labels';
import { formatNumber } from '@/lib/format';
import { draftFloors, type BuildingDraft, type CapacityDraft, type LevelsDraft } from './project-levels';

// The planned number of units of each activity, per building or floor, against the units that already exist.
export default function ProjectPlanner({ buildings, project, capacity, tally, onChange }: {
  buildings: BuildingDraft[]; project: LevelsDraft; capacity: CapacityDraft[]; tally: Tally[]; onChange: (rows: CapacityDraft[]) => void;
}) {
  const { lang, t } = useLabels(UNIT_PROJECTS);
  const counters = countCapacity(capacity.map((c) => ({ ...c, count: Number(c.count) || 0 })), tally);
  const num = (n: number) => formatNumber(n, lang);
  const floorsIn = (code: string) => {
    if (!code) return buildings.length ? [] : draftFloors(project);
    const b = buildings.find((x) => x.code === code);
    return b ? draftFloors(b) : [];
  };
  const edit = (i: number, patch: Partial<CapacityDraft>) => onChange(capacity.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  return (
    <div className="space-y-3 rounded-xl border border-accent/30 p-3">
      <p className="text-sm font-bold" style={{ color: GOLD }}>{t('capTitle')}</p>
      <div role="status" className="grid grid-cols-3 gap-2">
        <Stat label={t('cap_planned')} value={num(counters.total.planned)} />
        <Stat label={t('cap_added')} value={num(counters.total.added)} />
        <Stat label={t('cap_remaining')} value={num(counters.total.remaining)} />
      </div>
      {counters.types.length > 0 && (
        <ul className="space-y-1 text-xs text-foreground">
          {counters.types.map((x) => (
            <li key={x.type}>{UNIT_TYPE_ICONS[x.type]} {UNIT_TYPE_NAMES[x.type][lang]}: {t('capLine', { p: num(x.planned), a: num(x.added), r: num(x.remaining) })}</li>
          ))}
        </ul>
      )}
      {capacity.map((c, i) => (
        <div key={i} className="space-y-1 rounded-lg bg-input p-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <select className={inputCls} aria-label={t('f_building')} value={c.building} onChange={(e) => edit(i, { building: e.target.value, floor: '' })}>
              <option value="">{t('wholeProject')}</option>
              {buildings.map((b) => <option key={b.code} value={b.code}>{b.name[lang] || b.code}</option>)}
            </select>
            <select className={inputCls} aria-label={t('f_floor')} value={c.floor} onChange={(e) => edit(i, { floor: e.target.value })}>
              <option value="">{t('allFloors')}</option>
              {floorsIn(c.building).map((f) => <option key={f.code} value={f.code}>{floorLabel(f.code, lang, f.custom)}</option>)}
            </select>
            <select className={inputCls} aria-label={t('f_type')} value={c.type} onChange={(e) => edit(i, { type: e.target.value as UnitType })}>
              {UNIT_TYPES.map((u) => <option key={u} value={u}>{UNIT_TYPE_ICONS[u]} {UNIT_TYPE_NAMES[u][lang]}</option>)}
            </select>
            <input className={inputCls} inputMode="numeric" aria-label={t('cap_planned')} placeholder={t('cap_planned')} value={c.count} onChange={(e) => edit(i, { count: e.target.value })} />
            <Btn small kind="danger" onClick={() => onChange(capacity.filter((_, j) => j !== i))}>{t('remove')}</Btn>
          </div>
          <p className="text-xs text-muted-foreground">{t('capLine', { p: num(counters.rows[i].count), a: num(counters.rows[i].added), r: num(counters.rows[i].remaining) })}</p>
        </div>
      ))}
      <Btn small kind="ghost" onClick={() => onChange([...capacity, { building: buildings[0]?.code ?? '', floor: '', type: buildings[0] && buildings[0].use !== 'mixed' ? buildings[0].use : 'commercial', count: '' }])}>{t('cap_add')}</Btn>
    </div>
  );
}
