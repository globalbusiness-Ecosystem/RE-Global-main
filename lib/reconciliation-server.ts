import 'server-only';
import { adminDb } from '@/lib/firebase-admin';
import { chainFindings, dbFindings, orphanRefs, recordFindings, type Finding } from '@/lib/deal-snapshot';
import { loadTies, readDeal } from '@/lib/deal-reconcile-server';
import { readStatus } from '@/lib/tx-submit-server';
import { ALERT_FOR_MS, STALE_AFTER_MS, oldestFirst, type DealRow, type Report, type TxRow } from '@/lib/reconciliation';

// Reads the chain and our records and writes only two things: the final answer the network gave for a sent transaction, and the report.
// No contract, payment or holding is ever changed here, and nothing is sent to the chain. A result without a network answer changes nothing.

const report = () => adminDb.collection('reconciliation').doc('latest');

export async function lastReport(): Promise<Report | null> {
  const d = await report().get();
  return d.exists ? (d.data() as Report) : null;
}

const txRow = (x: Record<string, unknown>, error = String(x.error ?? '')): TxRow => ({ hash: String(x.hash ?? ''), fn: String(x.fn ?? ''), contractId: String(x.contractId ?? ''), atMs: Date.parse(String(x.at ?? '')) || 0, error });

async function settleTransactions(now: number, until: number) {
  const snap = await adminDb.collection('tx_submissions').where('status', 'in', ['PENDING', 'TRY_AGAIN_LATER']).limit(500).get();
  const stale: TxRow[] = []; const failed: TxRow[] = []; let settled = 0;
  for (const doc of oldestFirst(snap.docs, (d) => Number(d.data().checkedMs) || 0)) {
    const x = doc.data();
    const s = Date.now() < until ? await readStatus(String(x.hash)) : null;
    if (s?.read === 'ok' && (s.status === 'SUCCESS' || s.status === 'FAILED')) {
      await doc.ref.update({ status: s.status, ledger: s.ledger, error: s.error, checkedMs: now });
      settled += 1;
      if (s.status === 'FAILED') failed.push(txRow(x, s.error));
      continue;
    }
    if (s) await doc.ref.update({ checkedMs: now });
    const row = txRow(x);
    if (now - row.atMs > STALE_AFTER_MS) stale.push(row);
  }
  return { stale, failed, settled };
}

async function checkDeals(previous: readonly DealRow[], now: number, until: number) {
  const { ties, refs } = await loadTies();
  const before = new Map(previous.map((d) => [d.platformId, d]));
  const byDeal = new Map(refs.map((r) => [`${r.contractId}:${r.dealId}`, r]));
  const deals: DealRow[] = [];
  for (const t of oldestFirst(ties, (x) => before.get(x.platformId)?.triedMs ?? 0)) {
    const last = before.get(t.platformId);
    const ours = dbFindings(t, byDeal.get(`${t.contractId}:${t.dealId}`));
    const row: DealRow = { platformId: t.platformId, contractId: t.contractId, dealId: t.dealId, propertyTitle: t.propertyTitle, state: last?.state ?? '', findings: [], checkedMs: last?.checkedMs ?? 0, triedMs: last?.triedMs ?? 0 };
    // What the network showed last time stays until it answers again: silence never clears a difference.
    let chain: Finding[] = (last?.findings ?? []).filter((f) => f !== 'no_ref' && f !== 'ref_other' && f !== 'unreachable');
    if (Date.now() < until) {
      const c = await readDeal(t.contractId, t.dealId);
      row.triedMs = now;
      if (c.read === 'unreachable') chain = [...chain, 'unreachable'];
      else {
        chain = [...chainFindings(c.read, c.snapshot, Math.floor(now / 1000)), ...recordFindings(c.snapshot, t.status)];
        row.state = c.snapshot?.state ?? '';
        row.checkedMs = now;
      }
    }
    row.findings = [...ours, ...chain];
    deals.push(row);
  }
  return { deals, orphans: orphanRefs(refs, ties).length };
}

/** One run, bounded in time. Safe to repeat. */
export async function runReconciliation(now = Date.now(), budgetMs = 25_000): Promise<Report> {
  const started = Date.now();
  const previous = await lastReport();
  // Half the time for each, so a long queue of transactions cannot keep the deals from being checked.
  const tx = await settleTransactions(now, started + budgetMs / 2);
  const checked = await checkDeals(previous?.deals ?? [], now, started + budgetMs);
  const kept = (previous?.failed ?? []).filter((f) => now - f.atMs < ALERT_FOR_MS && !tx.failed.some((x) => x.hash === f.hash));
  const out: Report = { atMs: now, ...checked, stale: tx.stale, failed: [...tx.failed, ...kept].slice(0, 100), settled: tx.settled };
  await report().set(out);
  return out;
}
