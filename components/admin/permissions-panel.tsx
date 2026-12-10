'use client';

import { useEffect, useMemo, useState } from 'react';
import type { DeployedContract } from '@/lib/deployed-contracts';
import { GROUP_LIST, ROLES, permissionMatrix, type Access } from '@/lib/admin-roles';
import { reviewArbiters } from '@/lib/arbiter-review';
import { adminApi, UnauthorizedError, Badge, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { PERMS } from '@/lib/admin-panels-i18n';

type Key = keyof typeof PERMS & string;
const MARK: Record<Access, string> = { write: '✏️', read: '👁', none: '—' };
const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-4)}`;

// Who can do what: the roles of the admin panel against its areas (as the server decides it), and the weak spots in who may decide a dispute.
// It only reads. It holds no key and sends nothing.
export default function PermissionsPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLabels(PERMS);
  const [rows, setRows] = useState<DeployedContract[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    adminApi<{ contracts: DeployedContract[] }>('/api/admin/deployed-contracts').then((d) => setRows(d.contracts))
      .catch((e) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setErr(e instanceof Error ? e.message : t('error')); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const matrix = useMemo(() => permissionMatrix(), []);
  const findings = useMemo(() => (rows ? reviewArbiters(rows) : null), [rows]);

  return (
    <div className="space-y-4">
      <Card title={t('rolesTitle')}>
        <p className="mb-3 text-xs text-muted-foreground">{t('rolesIntro')}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-xs text-foreground">
            <thead>
              <tr>
                <th scope="col" className="p-2 text-start">{t('role')}</th>
                {GROUP_LIST.map((g) => <th key={g} scope="col" className="p-2 text-center font-semibold">{t(`g_${g}` as Key)}</th>)}
              </tr>
            </thead>
            <tbody>
              {ROLES.map((role) => (
                <tr key={role} className="border-t border-border">
                  <th scope="row" className="p-2 text-start font-semibold">{t(`r_${role}` as Key)}</th>
                  {GROUP_LIST.map((g) => {
                    const a = matrix.find((m) => m.role === role && m.group === g)!.access;
                    return <td key={g} className="p-2 text-center"><span aria-hidden>{MARK[a]}</span><span className="sr-only">{t(`a_${a}` as Key)}</span></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">✏️ {t('a_write')} · 👁 {t('a_read')} · — {t('a_none')}</p>
      </Card>
      <Card title={t('arbTitle')} right={findings ? <Badge tone={findings.length === 0 ? 'green' : 'gold'}>{findings.length === 0 ? t('clean') : t('count', { n: findings.length })}</Badge> : undefined}>
        <p className="mb-3 text-xs text-muted-foreground">{t('arbIntro')}</p>
        {!findings ? <p className="text-sm text-muted-foreground" role="status">{err ? '❌ ' + err : '…'}</p>
          : findings.length === 0 ? <p className="text-sm">✅ {t('noFindings')}</p> : (
            <ul className="space-y-2">
              {findings.map((f, i) => (
                <li key={i} className="rounded-xl border border-border bg-input p-3 text-xs text-foreground">
                  <p className="text-sm font-bold">⚠️ {t(`f_${f.id}` as Key)}</p>
                  <p className="mt-1 font-mono text-muted-foreground" dir="ltr">{f.contractId ? short(f.contractId) : f.signer ? `${short(f.signer)} → ${(f.contracts ?? []).map(short).join(', ')}` : ''}</p>
                  <p className="mt-1 text-muted-foreground">{t(`h_${f.id}` as Key)}</p>
                </li>
              ))}
            </ul>
          )}
      </Card>
    </div>
  );
}
