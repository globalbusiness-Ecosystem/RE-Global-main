'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Field, inputCls } from './admin-ui';
import { COUNTRIES, type LegalProfile } from '@/lib/legal-profiles';
import { useLabels } from './admin-lang';
import { LEGALP } from '@/lib/admin-panels-i18n';

const FIELDS: { k: 'statusLine' | 'governingLaw' | 'extraClause' | 'noticeEn' | 'noticeAr'; label: 'lg_statusLine' | 'lg_governingLaw' | 'lg_extraClause' | 'lg_noticeEn' | 'lg_noticeAr'; long?: boolean }[] = [
  { k: 'statusLine', label: 'lg_statusLine' },
  { k: 'governingLaw', label: 'lg_governingLaw' },
  { k: 'extraClause', label: 'lg_extraClause', long: true },
  { k: 'noticeEn', label: 'lg_noticeEn', long: true },
  { k: 'noticeAr', label: 'lg_noticeAr', long: true },
];

export default function LegalSettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(LEGALP);
  const [code, setCode] = useState('EG');
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [defaults, setDefaults] = useState<LegalProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    setForm(null); setMsg('');
    adminApi<{ defaults: LegalProfile; current: LegalProfile }>(`/api/admin/legal?country=${code}`)
      .then((d) => { setDefaults(d.defaults); setForm({ ...d.current } as any); })
      .catch((e) => (e instanceof UnauthorizedError ? onUnauthorized() : setMsg('❌ ' + e.message)));
  }, [code, onUnauthorized]);

  // Only fields that differ from the built-in text are stored, so "reset" simply clears them.
  const save = async (reset = false) => {
    if (!form || !defaults) return;
    const override: Record<string, string> = {};
    if (!reset) for (const f of FIELDS) if ((form[f.k] || '').trim() !== (defaults[f.k] || '').trim()) override[f.k] = form[f.k];
    setBusy(true); setMsg('');
    try {
      await adminApi('/api/admin/legal', { method: 'PUT', body: JSON.stringify({ country: code, override }) });
      if (reset) setForm({ ...defaults } as any);
      setMsg(reset ? t('lg_resetOk') : t('lg_saved'));
    } catch (e: any) {
      if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('lg_title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('lg_intro')}</p>
      <Field label={t('lg_country')}>
        <select className={inputCls} value={code} onChange={(e) => setCode(e.target.value)}>
          {Object.entries(COUNTRIES).map(([c, n]) => <option key={c} value={c}>{n[lang]} ({c})</option>)}
        </select>
      </Field>
      {!form && !msg && <p className="mt-3 text-xs text-muted-foreground">{t('loading')}</p>}
      {form && (
        <div className="mt-3 space-y-3">
          {FIELDS.map((f) => (
            <Field key={f.k} label={t(f.label)}>
              {f.long
                ? <textarea rows={3} className={inputCls} dir="auto" value={form[f.k] || ''} onChange={(e) => setForm({ ...form, [f.k]: e.target.value })} />
                : <input className={inputCls} dir="auto" value={form[f.k] || ''} onChange={(e) => setForm({ ...form, [f.k]: e.target.value })} />}
            </Field>
          ))}
          <div className="flex gap-2">
            <Btn onClick={() => save(false)} disabled={busy}>{busy ? '...' : t('save')}</Btn>
            <Btn kind="ghost" onClick={() => save(true)} disabled={busy}>{t('lg_reset')}</Btn>
          </div>
        </div>
      )}
      {msg && <p className="mt-2 text-xs text-foreground">{msg}</p>}
    </Card>
  );
}
