'use client';
import { useState } from 'react';
import { usePiAuth } from '@/contexts/pi-auth-context';
import { pt, type PartnerTextKey } from '@/lib/partners-i18n';
import { DETAILS_MAX, WEB_METHODS } from '@/lib/partner-payout';

type Saved = { path: 'pi' | 'web'; method: string; details: string };

// How the partner wants to be paid. Pi partners are paid in Pi; web partners pick a method and give the details the team needs.
export function PartnerPayout({ language, initial }: { language: string; initial: Saved }) {
  const { accessToken } = usePiAuth();
  const isPi = initial.path === 'pi';
  const [method, setMethod] = useState(isPi ? 'pi' : initial.method || 'bank');
  const [details, setDetails] = useState(initial.details);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const tooShort = !isPi && details.trim().length < 4;

  const save = async () => {
    if (busy || !accessToken || tooShort) return;
    setBusy(true); setMsg('');
    try {
      const res = await fetch('/api/partners/payout', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ method, details }) });
      setMsg(pt(res.ok ? 'payoutSaved' : 'payoutError', language));
    } catch { setMsg(pt('payoutError', language)); } finally { setBusy(false); }
  };
  const field = 'w-full rounded-lg border border-border bg-input px-3 py-2 text-sm text-foreground';
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <h3 className="font-semibold text-foreground">{pt('payoutTitle', language)}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{pt(isPi ? 'payoutPiNote' : 'payoutWebNote', language)}</p>
      {!isPi && (
        <label className="mt-3 block text-sm text-foreground">{pt('payoutMethod', language)}
          <select className={`${field} mt-1`} value={method} onChange={(e) => setMethod(e.target.value)}>
            {WEB_METHODS.map((m) => <option key={m} value={m}>{pt(`payout_${m}` as PartnerTextKey, language)}</option>)}
          </select>
        </label>
      )}
      <label className="mt-3 block text-sm text-foreground">{pt(isPi ? 'payoutPiDetails' : 'payoutDetails', language)}
        <input className={`${field} mt-1`} dir="ltr" maxLength={DETAILS_MAX} value={details} onChange={(e) => setDetails(e.target.value)} />
      </label>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" onClick={save} disabled={busy || tooShort || !accessToken} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground hover:opacity-90 disabled:opacity-50">{pt('payoutSave', language)}</button>
        {msg && <span className="text-xs text-muted-foreground" role="status">{msg}</span>}
      </div>
    </div>
  );
}
