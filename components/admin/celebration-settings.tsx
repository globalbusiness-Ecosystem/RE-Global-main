'use client';

import { useEffect, useState } from 'react';
import { adminApi, UnauthorizedError, Btn, Card, Field, inputCls } from './admin-ui';
import { CelebrationOverlay } from '@/components/celebration-overlay';
import { DEFAULT_CELEBRATION, DEFAULT_GREETING, MAX_GREETING, greetingFor, parseCelebration, type Celebration, type CelebrationKind, type Frequency } from '@/lib/celebration';
import { useLabels } from './admin-lang';
import { REWARDS } from '@/lib/admin-panels-i18n';

const MAX_AUDIO_MB = 8;
const AUDIO_TYPES = /^audio\/(mpeg|mp3|mp4|x-m4a|aac|ogg|wav|x-wav|webm)$/;
const FREQS: Frequency[] = ['once', 'daily', 'session'];

// Admin: the verification celebration (flowers, confetti, soft music) and the founder's bigger one with a spoken greeting.
export default function CelebrationSettings({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { lang, t } = useLabels(REWARDS);
  const [c, setC] = useState<Celebration | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [preview, setPreview] = useState<CelebrationKind | null>(null);

  const fail = (e: unknown) => { if (e instanceof UnauthorizedError) onUnauthorized(); else setMsg('❌ ' + (e instanceof Error ? e.message : t('err'))); };
  useEffect(() => {
    adminApi<Celebration>('/api/admin/celebration').then((d) => setC(parseCelebration(d))).catch(fail);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) return <Card title={t('ce_title')}>{msg || '...'}</Card>;
  const upd = (fn: (x: Celebration) => Celebration) => setC((cur) => (cur ? fn(cur) : cur));
  const setKind = (k: CelebrationKind, patch: Record<string, unknown>) => upd((x) => ({ ...x, [k]: { ...x[k], ...patch } }) as Celebration);

  const save = async () => {
    setBusy(true); setMsg('');
    try { const d = await adminApi<Celebration>('/api/admin/celebration', { method: 'PUT', body: JSON.stringify(c) }); setC(parseCelebration(d)); setMsg(t('ce_saved')); } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const uploadAudio = async (apply: (url: string) => void, file: File) => {
    if (!AUDIO_TYPES.test(file.type)) { setMsg(t('ce_badType')); return; }
    if (file.size > MAX_AUDIO_MB * 1024 * 1024) { setMsg(t('ce_tooBig', { n: MAX_AUDIO_MB })); return; }
    setBusy(true); setMsg(t('ce_preparing'));
    try {
      const d = await adminApi<{ uploadUrl: string; publicUrl: string }>('/api/admin/audio-upload-url', { method: 'POST', body: JSON.stringify({ type: file.type }) });
      const r = await fetch(d.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!r.ok) throw new Error(t('ce_uploadFail', { s: r.status }));
      apply(d.publicUrl);
      setMsg(t('ce_uploaded'));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const Kind = ({ k, title }: { k: CelebrationKind; title: string }) => {
    const s = c[k];
    const fu = c.founder;
    return (
      <div className="mb-4 rounded-xl border border-border bg-input p-3">
        <p className="mb-2 text-sm font-semibold text-accent">{title}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={s.enabled} onChange={(e) => setKind(k, { enabled: e.target.checked })} /> {t('ce_enabled')}</label>
          <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={s.music} onChange={(e) => setKind(k, { music: e.target.checked })} /> {t('ce_music')}</label>
          {k === 'founder' && <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={fu.voice} onChange={(e) => setKind(k, { voice: e.target.checked })} /> {t('ce_voice')}</label>}
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Field label={t('ce_volume', { n: s.volume })}>
            <input type="range" min={0} max={100} value={s.volume} onChange={(e) => setKind(k, { volume: Number(e.target.value) })} className="w-full" aria-label={t('ce_volumeAria')} />
          </Field>
          <Field label={t('ce_freq')}>
            <select className={inputCls} value={s.frequency} onChange={(e) => setKind(k, { frequency: e.target.value })}>
              {FREQS.map((f) => <option key={f} value={f}>{t(`ce_f_${f}` as const)}</option>)}
            </select>
          </Field>
        </div>
        <Field label={t('ce_musicUrl')}>
          <div className="flex flex-wrap items-center gap-2">
            <input className={inputCls + ' flex-1'} dir="ltr" placeholder="https://.../music.mp3" value={s.musicUrl ?? ''} onChange={(e) => setKind(k, { musicUrl: e.target.value })} />
            <label className="cursor-pointer rounded-lg border border-border px-3 py-1.5 text-xs text-foreground">{t('ce_upload')}<input type="file" accept="audio/*" className="hidden" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadAudio((u) => setKind(k, { musicUrl: u }), f); e.target.value = ''; }} /></label>
          </div>
        </Field>
        {k === 'founder' && (
          <>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Field label={t('ce_greetAr', { def: DEFAULT_GREETING.ar })}>
                <input className={inputCls} dir="rtl" maxLength={MAX_GREETING} value={fu.greeting?.ar ?? ''} onChange={(e) => upd((x) => ({ ...x, founder: { ...x.founder, greeting: { ...x.founder.greeting, ar: e.target.value } } }))} />
              </Field>
              <Field label={t('ce_greetEn', { def: DEFAULT_GREETING.en })}>
                <input className={inputCls} dir="ltr" maxLength={MAX_GREETING} value={fu.greeting?.en ?? ''} onChange={(e) => upd((x) => ({ ...x, founder: { ...x.founder, greeting: { ...x.founder.greeting, en: e.target.value } } }))} />
              </Field>
            </div>
            <Field label={t('ce_voiceUrl')}>
              <div className="flex flex-wrap items-center gap-2">
                <input className={inputCls + ' flex-1'} dir="ltr" placeholder="https://.../welcome.mp3" value={fu.voiceUrl ?? ''} onChange={(e) => setKind(k, { voiceUrl: e.target.value })} />
                <label className="cursor-pointer rounded-lg border border-border px-3 py-1.5 text-xs text-foreground">{t('ce_upload')}<input type="file" accept="audio/*" className="hidden" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadAudio((u) => setKind(k, { voiceUrl: u }), f); e.target.value = ''; }} /></label>
              </div>
            </Field>
          </>
        )}
        <div className="mt-2"><Btn small kind="ghost" onClick={() => setPreview(k)}>{t('ce_try')}</Btn></div>
      </div>
    );
  };

  return (
    <Card title={t('ce_title2')}>
      <p className="mb-3 text-xs text-muted-foreground">{t('ce_intro')}</p>
      <label className="mb-3 flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={c.enabled} onChange={(e) => upd((x) => ({ ...x, enabled: e.target.checked }))} /> {t('ce_all')}</label>
      {Kind({ k: 'user', title: t('ce_userTitle') })}
      {Kind({ k: 'founder', title: t('ce_founderTitle') })}
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => void save()} disabled={busy}>{busy ? '...' : t('save')}</Btn>
        <Btn kind="ghost" onClick={() => setC(DEFAULT_CELEBRATION)} disabled={busy}>{t('ce_defaults')}</Btn>
      </div>
      {msg && <p className="mt-2 text-xs text-foreground">{msg}</p>}
      {preview && <CelebrationOverlay kind={preview} language={lang} level={preview === 'founder' ? 7 : 3} name="Elsayed" settings={c[preview]} greeting={preview === 'founder' ? greetingFor(c, lang) : undefined} onClose={() => setPreview(null)} />}
    </Card>
  );
}
