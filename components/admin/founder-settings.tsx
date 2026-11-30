'use client';

import { useEffect, useState } from 'react';
import { MAX_FOUNDER_NAME, MAX_FOUNDER_ROLE, MAX_FOUNDER_BIO, MAX_FOUNDER_QUOTE, type Founder } from '@/lib/founder';
import { VerifiedBadge } from '@/components/verified-badge';
import { BADGE_LEVELS, badgeLevelName } from '@/lib/badge-level';
import { shrinkImage } from '@/lib/shrink-image';
import { authHeaders } from '@/lib/api-token';
import { fetchPrefs, fetchStepUpToken } from '@/lib/stepup-client';
import { adminApi, UnauthorizedError, Btn, Card, inputCls } from './admin-ui';
import { useLabels } from './admin-lang';
import { ABOUTF } from '@/lib/admin-panels-i18n';

type Status = { linked: boolean; linkedCount: number; linkedToMe: boolean; signedIn: boolean };
type Draft = Omit<Founder, 'role' | 'bio' | 'quote'> & { role: { en: string; ar: string }; bio: { en: string; ar: string }; quote: { en: string; ar: string } };
const t2 = (v: { en?: string; ar?: string } | null) => ({ en: v?.en ?? '', ar: v?.ar ?? '' });
const toDraft = (f: Founder): Draft => ({ ...f, role: t2(f.role), bio: t2(f.bio), quote: t2(f.quote) });
const pack = (v: { en: string; ar: string }) => (v.en.trim() || v.ar.trim() ? { en: v.en, ar: v.ar } : null);
const payload = (d: Draft) => ({ enabled: d.enabled, name: d.name ?? '', photoUrl: d.photoUrl ?? '', role: pack(d.role), bio: pack(d.bio), quote: pack(d.quote), linkedin: d.linkedin ?? '', website: d.website ?? '', badgeLevel: d.badgeLevel });

// The founder card on the About page: photo and words, and which account is the founder (the platform then shows it a 👑 Founder label).
export default function FounderSettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(ABOUTF);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState('');
  const [status, setStatus] = useState<Status>({ linked: false, linkedCount: 0, linkedToMe: false, signedIn: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const fail = (e: unknown) => {
    if (e instanceof UnauthorizedError) onUnauthorized();
    else setMsg('❌ ' + (e instanceof Error ? e.message : t('err')));
  };
  const apply = (d: Founder & Status) => { const x = toDraft(d); setDraft(x); setSaved(JSON.stringify(payload(x))); setStatus({ linked: d.linked, linkedCount: d.linkedCount ?? (d.linked ? 1 : 0), linkedToMe: d.linkedToMe, signedIn: d.signedIn }); };
  const call = (init?: RequestInit) => adminApi<Founder & Status>('/api/admin/founder', { ...init, headers: { ...(init?.headers as Record<string, string>), ...authHeaders() } });

  useEffect(() => { call().then(apply).catch(fail); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const upload = async (file: File) => {
    setBusy(true); setMsg('');
    try {
      const blob = await shrinkImage(file, 900, 0.88);
      const fd = new FormData();
      fd.append('file', new File([blob], 'founder.webp', { type: 'image/webp' }));
      const d = await adminApi<{ url: string }>('/api/admin/upload-image', { method: 'POST', body: fd });
      setDraft((x) => (x ? { ...x, photoUrl: d.url } : x));
      setMsg(t('uploaded'));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const save = async () => {
    if (!draft) return;
    setBusy(true); setMsg('');
    try { apply(await call({ method: 'PUT', body: JSON.stringify(payload(draft)) })); setMsg(t('saved')); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const link = async (on: boolean) => {
    setBusy(true); setMsg('');
    try {
      const headers: Record<string, string> = {};
      if (on) {
        // Linking an account as the founder needs a fingerprint / face check on this device (a passkey), so nobody else can claim it.
        const bearer = (authHeaders().Authorization || '').replace(/^Bearer\s+/i, '');
        const prefs = bearer ? await fetchPrefs(bearer) : null;
        if (prefs && prefs.passkeys === 0) { setMsg(t('fo_needPasskey')); return; }
        const tk = bearer ? await fetchStepUpToken(bearer) : null;
        if (!tk || !tk.ok) { setMsg(tk && tk.reason === 'cancelled' ? t('fo_cancelled') : t('fo_stepFail')); return; }
        headers['X-Stepup-Token'] = tk.token;
      }
      apply(await call({ method: 'PUT', headers, body: JSON.stringify({ linkMe: on }) }));
      setMsg(on ? t('fo_linkedOk') : t('fo_unlinkedOk'));
    } catch (e) {
      if (e instanceof Error && e.message === 'passkey_required') setMsg(t('fo_needPasskey2'));
      else if (e instanceof Error && e.message === 'stepup_required') setMsg(t('fo_stepNeeded'));
      else fail(e);
    } finally { setBusy(false); }
  };

  const changed = !!draft && JSON.stringify(payload(draft)) !== saved;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((x) => (x ? { ...x, [k]: v } : x));
  const setLang = (k: 'role' | 'bio' | 'quote', l: 'en' | 'ar', v: string) => setDraft((x) => (x ? { ...x, [k]: { ...x[k], [l]: v } } : x));

  return (
    <Card title={t('fo_title')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('fo_intro')}</p>
      {draft ? (
        <>
          <div className="mb-4 rounded-xl border border-border bg-input p-3">
            <p className="mb-2 text-sm text-foreground">{(status.linkedToMe ? t('fo_linkedMe') : status.linked ? t('fo_linkedOther') : t('fo_linkedNone')) + (status.linkedCount > 0 ? t('fo_count', { n: status.linkedCount }) : '')}</p>
            {!status.signedIn && <p className="mb-2 text-xs text-amber-400">{t('fo_needSignIn')}</p>}
            <p className="mb-2 text-xs text-muted-foreground">{t('fo_secure')}</p>
            <div className="flex flex-wrap gap-2">
              <Btn small onClick={() => void link(true)} disabled={busy || !status.signedIn || status.linkedToMe}>{t('fo_link')}</Btn>
              {status.linkedToMe && <Btn small kind="ghost" onClick={() => void link(false)} disabled={busy}>{t('fo_unlink')}</Btn>}
            </div>
          </div>

          <label className="mb-3 flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={draft.enabled} onChange={(e) => set('enabled', e.target.checked)} /> {t('fo_show')}</label>
          <div className="mb-4 flex items-center gap-4">
            <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 border-accent bg-input">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {draft.photoUrl ? <img src={draft.photoUrl} alt="" className="h-full w-full object-cover" /> : <span className="text-[11px] text-muted-foreground">{t('fo_noPhoto')}</span>}
            </div>
            <div className="flex flex-col gap-2">
              <label className="cursor-pointer rounded-lg border border-border px-3 py-2 text-center text-sm text-foreground hover:bg-muted">
                {draft.photoUrl ? t('fo_changePhoto') : t('fo_uploadPhoto')}
                <input type="file" accept="image/png,image/jpeg,image/webp" aria-label={t('fo_photoAria')} className="hidden" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
              </label>
              {draft.photoUrl && <Btn small kind="ghost" onClick={() => set('photoUrl', null)}>{t('fo_removePhoto')}</Btn>}
            </div>
          </div>
          <input aria-label={t('fo_nameAria')} placeholder={t('fo_name')} maxLength={MAX_FOUNDER_NAME} value={draft.name ?? ''} onChange={(e) => set('name', e.target.value || null)} className={inputCls + ' mb-2'} />
          <div className="mb-2 grid gap-2 sm:grid-cols-2">
            <input aria-label={t('fo_roleArAria')} dir="rtl" placeholder={t('fo_roleAr')} maxLength={MAX_FOUNDER_ROLE} value={draft.role.ar} onChange={(e) => setLang('role', 'ar', e.target.value)} className={inputCls} />
            <input aria-label={t('fo_roleEnAria')} dir="ltr" placeholder={t('fo_roleEn')} maxLength={MAX_FOUNDER_ROLE} value={draft.role.en} onChange={(e) => setLang('role', 'en', e.target.value)} className={inputCls} />
            <textarea aria-label={t('fo_bioArAria')} dir="rtl" rows={5} placeholder={t('fo_bioAr')} maxLength={MAX_FOUNDER_BIO} value={draft.bio.ar} onChange={(e) => setLang('bio', 'ar', e.target.value)} className={inputCls} />
            <textarea aria-label={t('fo_bioEnAria')} dir="ltr" rows={5} placeholder={t('fo_bioEn')} maxLength={MAX_FOUNDER_BIO} value={draft.bio.en} onChange={(e) => setLang('bio', 'en', e.target.value)} className={inputCls} />
            <input aria-label={t('fo_quoteArAria')} dir="rtl" placeholder={t('fo_quoteAr')} maxLength={MAX_FOUNDER_QUOTE} value={draft.quote.ar} onChange={(e) => setLang('quote', 'ar', e.target.value)} className={inputCls} />
            <input aria-label={t('fo_quoteEnAria')} dir="ltr" placeholder={t('fo_quoteEn')} maxLength={MAX_FOUNDER_QUOTE} value={draft.quote.en} onChange={(e) => setLang('quote', 'en', e.target.value)} className={inputCls} />
            <input aria-label={t('fo_linkedin')} dir="ltr" placeholder="https://www.linkedin.com/in/..." maxLength={300} value={draft.linkedin ?? ''} onChange={(e) => set('linkedin', e.target.value || null)} className={inputCls} />
            <input aria-label={t('website')} dir="ltr" placeholder={t('websitePh')} maxLength={300} value={draft.website ?? ''} onChange={(e) => set('website', e.target.value || null)} className={inputCls} />
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-input p-3">
            <VerifiedBadge language={lang} size={30} level={draft.badgeLevel} />
            <label className="text-sm text-foreground" htmlFor="founder-badge-level">{t('fo_badge')}</label>
            <select id="founder-badge-level" className={inputCls + ' max-w-[220px]'} value={draft.badgeLevel} onChange={(e) => set('badgeLevel', Number(e.target.value))}>
              {BADGE_LEVELS.map((l) => <option key={l} value={l}>{l} · {badgeLevelName(l, lang)}</option>)}
            </select>
            <p className="w-full text-xs text-muted-foreground">{t('fo_badgeHelp')}</p>
          </div>
          <Btn onClick={() => void save()} disabled={busy || !changed}>{busy ? '...' : t('save')}</Btn>
        </>
      ) : <p className="text-sm text-muted-foreground">...</p>}
      {msg && <p className="mt-2 text-xs text-foreground">{msg}</p>}
    </Card>
  );
}
