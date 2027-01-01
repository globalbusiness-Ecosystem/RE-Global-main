'use client';

import { useEffect, useState } from 'react';
import { Home } from 'lucide-react';
import { usePiAuth } from '@/contexts/pi-auth-context';
import { formatPropertyPrice } from '@/lib/price-format';
import { formatDate, formatMoney } from '@/lib/format';
import { pendingOwed } from '@/lib/market-rules';
import { MyBookingsList, type Booked } from '@/components/my-bookings-list';
import type { AssetSection, AssetCounts } from '@/lib/contracts-tabs';
import { saveOfflineBookings, loadOfflineBookings, browserStore } from '@/lib/offline-bookings';
import { saveOfflineAssets, loadOfflineAssets, OFFLINE_COPY_I18N } from '@/lib/offline-assets';
import type { NavLanguage } from '@/lib/nav-i18n';
import { al } from '@/lib/asset-labels';
import { cancelDaysLeft } from '@/lib/share-cancel-rules';

type Owned = { id: string; propertyTitle: string; location?: string | null; amount: number; currency: string; status: string; createdAt: string | null; paymentId: string };

// The signed-in user's purchased properties.

type Payout = { id: string; kind: string; amount: number; status: string };

type Holding = { id: string; own?: boolean; propertyTitle: string; shares: number; totalShares: number; amount: number; status: string; createdAt?: string | null };

// `section` picks what to show: one section, nothing (null, only loads and reports counts), or everything (undefined).
export function MyProperties({ language, section, onCounts }: { language: string; section?: AssetSection | null; onCounts?: (c: AssetCounts) => void }) {
  const { accessToken, user } = usePiAuth();
  const uid = user?.uid ?? '';
  const [offlineAt, setOfflineAt] = useState<number | null>(null);
  const [items, setItems] = useState<Owned[] | null>(null);
  const [bookings, setBookings] = useState<Booked[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [asking, setAsking] = useState<string | null>(null); // the purchase the investor is about to cancel
  const [cancelMsg, setCancelMsg] = useState('');
  const show = (s: AssetSection) => section === undefined || section === s;

  useEffect(() => {
    if (!accessToken) { setItems(null); setBookings([]); setHoldings([]); setPayouts([]); setOfflineAt(null); return; }
    let alive = true;
    fetch('/api/my-properties', { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => { if (alive) { setOfflineAt(null); setItems(Array.isArray(d.items) ? d.items : []); setBookings(Array.isArray(d.bookings) ? d.bookings : []); { const st = browserStore(); if (st && uid && Array.isArray(d.bookings)) saveOfflineBookings(st, uid, d.bookings, Date.now()); } setHoldings(Array.isArray(d.holdings) ? d.holdings : []); setPayouts(Array.isArray(d.payouts) ? d.payouts : []); { const st = browserStore(); if (st && uid && Array.isArray(d.holdings) && Array.isArray(d.payouts)) saveOfflineAssets(st, uid, { holdings: d.holdings, payouts: d.payouts }, Date.now()); } } })
      .catch(() => {
        if (!alive) return;
        // The network is down: show the last copy of this user's own bookings, clearly marked as old.
        const st = browserStore();
        const saved = st && uid ? loadOfflineBookings(st, uid, Date.now()) : null;
        setItems([]);
        const savedAssets = st && uid ? loadOfflineAssets(st, uid, Date.now()) : null;
        if (saved) { setBookings(saved.bookings); setOfflineAt(saved.at); }
        if (savedAssets) { setHoldings(savedAssets.holdings as Holding[]); setPayouts(savedAssets.payouts); setOfflineAt((prev) => Math.max(prev ?? 0, savedAssets.at)); }
      });
    return () => { alive = false; };
  }, [accessToken, uid]);

  useEffect(() => {
    onCounts?.({ bookings: bookings.length, properties: items?.length ?? 0, shares: holdings.length, owed: payouts.length });
  }, [items, bookings, holdings, payouts, onCounts]);

  // The investor cancels their own purchase: the server puts the shares back and queues the refund. The list is refreshed from the server's answer.
  const cancelPurchase = async (id: string) => {
    setCancelMsg('');
    try {
      const r = await fetch('/api/shares/cancel', { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentId: id }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setCancelMsg(al('cancelFail', language) + String(d.error ?? r.status)); return; }
      setHoldings((hs) => hs.map((x) => (x.id === id ? { ...x, status: 'cancelled' } : x)));
      setPayouts((ps) => [{ id: `refund-${id}`, kind: 'refund', amount: Number(d.refund) || 0, status: 'pending' }, ...ps.filter((p) => p.id !== `refund-${id}`)]);
      setCancelMsg(al('cancelDone', language));
    } catch { setCancelMsg(al('cancelFail', language)); } finally { setAsking(null); }
  };

  if (section === null) return null;
  if (!items || (items.length === 0 && bookings.length === 0 && holdings.length === 0 && payouts.length === 0)) return null;
  return (
    <>
    {offlineAt !== null && (
      <p role="status" className="rounded-md border border-yellow-500/40 bg-yellow-500/10 p-2 text-xs text-yellow-300">
        {(OFFLINE_COPY_I18N[language as NavLanguage] ?? OFFLINE_COPY_I18N.en).replace('{date}', formatDate(new Date(offlineAt).toISOString(), language))}
      </p>
    )}
    {show('properties') && items.length > 0 && (
    <section className="rounded-lg border border-accent/40 p-4 space-y-3" style={{ backgroundColor: '#1a2332' }}>
      <h2 className="text-sm font-bold text-accent flex items-center gap-2">
        <Home className="w-4 h-4" /> {al('myProperties', language)} ({items.length})
      </h2>
      {items.map((o) => (
        <div key={o.id} className="flex items-center justify-between gap-3 rounded-md border border-white/10 p-3">
          <div className="min-w-0">
            <p className="text-white text-sm font-semibold truncate">{o.propertyTitle}</p>
            {o.location && <p className="text-xs text-gray-400 truncate">{o.location}</p>}
            {o.createdAt && <p className="text-[11px] text-gray-500">{formatDate(o.createdAt, language)}</p>}
          </div>
          <div className="text-right shrink-0">
            <p className="text-accent text-sm font-bold">{formatPropertyPrice({ price: o.amount, currency: o.currency }, language)}</p>
            <p className={`text-[11px] ${o.status === 'review' ? 'text-yellow-400' : 'text-green-400'}`}>
              {o.status === 'review' ? al('underReview', language) : al('confirmed', language)}
            </p>
          </div>
        </div>
      ))}
    </section>
    )}
    {show('bookings') && bookings.length > 0 && <MyBookingsList bookings={bookings} language={language} />}
    {show('shares') && holdings.length > 0 && (
      <section className="rounded-lg border border-accent/40 p-4 space-y-3" style={{ backgroundColor: '#1a2332' }}>
        <h2 className="text-sm font-bold text-accent flex items-center justify-between">
          <span>📈 {al('myShares', language)} ({holdings.length})</span>
          <a href="/market" className="text-xs underline">{al('sharesMarket', language)}</a>
        </h2>
        {holdings.map((h) => (
          <div key={h.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-white/10 p-3">
            <div className="min-w-0">
              <p className="text-white text-sm font-semibold truncate">{h.propertyTitle}</p>
              <p className="text-xs text-gray-400">{h.shares} / {h.totalShares} {al('sharesWord', language)} ({Math.round((h.shares / h.totalShares) * 10000) / 100}%)</p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-accent text-sm font-bold">{formatMoney(h.amount, 'Pi', language)}</p>
              <p className={`text-[11px] ${h.status === 'review' ? 'text-yellow-400' : h.status === 'cancelled' ? 'text-red-400' : 'text-green-400'}`}>
                {h.status === 'review' ? al('underReview', language) : h.status === 'cancelled' ? al('cancelledRefund', language) : al('confirmed', language)}
              </p>
            </div>
            {h.own !== false && h.status === 'confirmed' && cancelDaysLeft(Date.parse(h.createdAt ?? ''), Date.now()) > 0 && (
              <div className="basis-full text-xs">
                {asking === h.id ? (
                  <div className="space-y-2 rounded-md border border-yellow-500/40 p-2">
                    <p className="text-yellow-300">{al('cancelAsk', language).replace('{n}', String(h.amount))}</p>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => cancelPurchase(h.id)} className="rounded bg-red-600 px-3 py-1 text-white">{al('cancelYes', language)}</button>
                      <button type="button" onClick={() => setAsking(null)} className="rounded border border-white/20 px-3 py-1 text-gray-300">{al('cancelKeep', language)}</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-500">{al('cancelDays', language).replace('{n}', String(cancelDaysLeft(Date.parse(h.createdAt ?? ''), Date.now())))}</span>
                    <button type="button" onClick={() => { setCancelMsg(''); setAsking(h.id); }} className="underline text-red-300">{al('cancelBuy', language)}</button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {cancelMsg && <p role="status" className="text-xs text-yellow-300">{cancelMsg}</p>}
      </section>
    )}
    {show('owed') && payouts.length > 0 && (
      <section className="rounded-lg border border-accent/40 p-4 space-y-3" style={{ backgroundColor: '#1a2332' }}>
        <h2 className="text-sm font-bold text-accent flex items-center justify-between">
          <span>💸 {al('owedToMe', language)}</span>
          {pendingOwed(payouts) > 0 && <span className="text-xs text-yellow-400">{al('pending', language)}: {pendingOwed(payouts)} π</span>}
        </h2>
        {payouts.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3 rounded-md border border-white/10 p-3">
            <p className="text-white text-sm">{p.kind === 'refund' ? al('refund', language) : al('shareProceeds', language)}</p>
            <div className="text-right shrink-0">
              <p className="text-accent text-sm font-bold">{formatMoney(p.amount, 'Pi', language)}</p>
              <p className={`text-[11px] ${p.status === 'paid' ? 'text-green-400' : 'text-yellow-400'}`}>{p.status === 'paid' ? al('paid', language) : al('pending', language)}</p>
            </div>
          </div>
        ))}
        <p className="text-[11px] text-gray-500">{al('manualNote', language)}</p>
      </section>
    )}
    </>
  );
}
