'use client';

import { useState } from 'react';
import { AUDIT, auditText, type Auth } from '@/lib/audit-surface-data';
import { Badge, Btn, Card } from './admin-ui';
import { useLabels } from './admin-lang';
import { AUDS } from '@/lib/admin-panels-i18n';

type Key = keyof typeof AUDS & string;
const TONE: Record<Auth, 'gray' | 'gold' | 'blue' | 'green'> = { none: 'gold', conditional: 'gold', caller: 'blue', admin: 'blue', quorum: 'green', deploy: 'gray' };

// The contracts that hold money or shares, and the project register, as an outside auditor wants to read them: who may call what. It only shows data that was
// written from the Rust source when the app was built. Nothing is read from the network and nothing is sent.
export default function AuditSurfacePanel() {
  const { t } = useLabels(AUDS);
  const [copied, setCopied] = useState('');
  const copy = async (name: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(name); setTimeout(() => setCopied(''), 2000); } catch { /* clipboard blocked */ }
  };
  const names = (l: string[]) => (l.length ? l.join(', ') : t('none'));
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">{t('intro')}</p>
      <p className="text-xs text-muted-foreground">{t('regen')}</p>
      {AUDIT.contracts.map((c) => (
        <Card key={c.name} title={c.name} right={<Btn small kind="ghost" onClick={() => copy(c.name, auditText(c))}>{copied === c.name ? t('copied') : t('copy')}</Btn>}>
          <p className="mb-2 font-mono text-[11px] text-muted-foreground" dir="ltr">{c.path}</p>
          <div className="mb-3 space-y-1 rounded-xl border border-border bg-input p-3 text-xs">
            <h3 className="font-bold">{t('review')}</h3>
            <p>{t('anyoneList')}: <span className="font-mono" dir="ltr">{names(c.anyone)}</span></p>
            <p>{t('quorumList')}: <span className="font-mono" dir="ltr">{names(c.quorum)}</span></p>
            <p>{t('codeList')}: <span className="font-mono" dir="ltr">{names(c.codeChange)}</span></p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-start text-muted-foreground"><th className="p-2 text-start">{t('fn')}</th><th className="p-2 text-start">{t('who')}</th><th className="p-2 text-start">{t('changes')}</th><th className="p-2 text-start">{t('note')}</th></tr></thead>
              <tbody>
                {c.entries.map((e) => (
                  <tr key={e.name} className="border-t border-border align-top">
                    <th scope="row" className="p-2 text-start font-mono" dir="ltr">{e.name}</th>
                    <td className="p-2"><Badge tone={TONE[e.auth]}>{t(`w_${e.auth}` as Key)}</Badge></td>
                    <td className="p-2">{e.writes ? t('yes') : t('no')}</td>
                    <td className="p-2 text-muted-foreground" dir="ltr">{e.doc || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer font-semibold">{t('constants')} · {t('errors')} · {t('keys')}</summary>
            <p className="mt-2 font-mono leading-6" dir="ltr">{c.constants.map((k) => `${k.name}=${k.value}`).join(', ')}</p>
            <p className="mt-2 font-mono leading-6" dir="ltr">{c.errors.map((e) => `${e.code} ${e.name}`).join(', ')}</p>
            <p className="mt-2 font-mono leading-6" dir="ltr">{c.keys.join(', ')}</p>
          </details>
        </Card>
      ))}
    </div>
  );
}
