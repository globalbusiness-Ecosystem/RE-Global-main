import 'server-only';
import { createHash } from 'node:crypto';
import { Address, Contract, Keypair, Operation, Transaction, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from '@stellar/stellar-sdk';
import { adminDb } from '@/lib/firebase-admin';
import { NETWORKS, isContractId } from '@/lib/escrow-config';
import { INCLUSION_FEE, VALID_SECONDS } from '@/lib/tx-build-server';
import { readStatus } from '@/lib/tx-submit-server';
import { isFinalStatus, type TxStatus } from '@/lib/tx-inspect';
import { MAX_BATCH, isAdminAddress, projectErrorName, readWasm, saleState, termsOf, unitState, type ChainSale, type ChainUnit, type Op, type Purchase, type UnitTerms } from '@/lib/project-contract';

// The project register contract, driven from the admin panel. This code holds NO key: it builds a transaction, the admin's own
// wallet signs it, and only a transaction built here (same hash) is ever passed to the network.
//   project_contracts/{projectId}  the contract of that project    project_contracts/_wasm  the uploaded code
//   project_contract_txs/{hash}    every transaction built here and what became of it
const net = NETWORKS['pi-testnet'];
const contracts = () => adminDb.collection('project_contracts');
const txs = () => adminDb.collection('project_contract_txs');
const server = () => new rpc.Server(net.rpc);

async function retry<T>(f: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await f(); } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
}

const str = (s: string) => nativeToScVal(s, { type: 'string' });
const u32 = (n: number) => nativeToScVal(n, { type: 'u32' });
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const vec = (items: xdr.ScVal[]) => xdr.ScVal.scvVec(items);
/** A contract struct is a map with symbol keys in alphabetical order. */
export const termsScVal = (t: UnitTerms): xdr.ScVal => xdr.ScVal.scvMap(
  ([['currency', sym(t.currency)], ['floor', nativeToScVal(t.floor, { type: 'i32' })], ['number', u32(t.number)], ['price', nativeToScVal(BigInt(t.price), { type: 'i128' })], ['shares', u32(t.shares)], ['unit_id', str(t.unitId)]] as [string, xdr.ScVal][])
    .map(([k, val]) => new xdr.ScMapEntry({ key: sym(k), val })),
);

export type ContractRow = { contractId: string; wasmHash: string; at: string };

export async function contractOf(projectId: string): Promise<ContractRow | null> {
  const d = (await contracts().doc(projectId).get()).data();
  return d && isContractId(d.contractId) ? { contractId: d.contractId, wasmHash: String(d.wasmHash ?? ''), at: String(d.at ?? '') } : null;
}
export async function uploadedWasm(): Promise<string> {
  const d = (await contracts().doc('_wasm').get()).data();
  return d && /^[0-9a-f]{64}$/.test(String(d.hash)) ? d.hash : '';
}
/** Forgets the link only: the contract stays on chain, and should be paused there first. */
export async function unlinkContract(projectId: string): Promise<string> {
  const row = await contractOf(projectId);
  if (row) await contracts().doc(projectId).delete();
  return row?.contractId ?? '';
}

const unitsOf = async (projectId: string) =>
  (await adminDb.collection('properties').where('projectId', '==', projectId).get()).docs
    .map((d) => d.data())
    .sort((a, b) => String(a.unitCode).localeCompare(String(b.unitCode), 'en', { numeric: true }));

export type ChainState = { read: 'ok' | 'not_found' | 'unreachable'; version: number; admin: string; pending: string; paused: boolean; units: Record<string, ChainUnit> };
const unread = (read: ChainState['read']): ChainState => ({ read, version: 1, admin: '', pending: '', paused: false, units: {} });
const unitKey = (contractId: string, unitId: string) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(contractId).toScAddress(), key: vec([sym('Unit'), str(unitId)]), durability: xdr.ContractDataDurability.persistent(),
}));

/** What the chain holds now, read straight from the ledger entries (no transaction, no key). */
export async function readChain(contractId: string, unitIds: string[]): Promise<ChainState> {
  try {
    const inst = (await retry(() => server().getLedgerEntries(new Contract(contractId).getFootprint()))).entries[0];
    if (!inst) return unread('not_found');
    const out = unread('ok');
    for (const e of inst.val.contractData().val().instance().storage() ?? []) {
      const name = String((scValToNative(e.key()) as unknown[])[0]);
      if (name === 'Admin') out.admin = String(scValToNative(e.val()));
      if (name === 'Pending') out.pending = String(scValToNative(e.val()));
      if (name === 'Version') out.version = Number(scValToNative(e.val())); // version 1 stores none
      if (name === 'Paused') out.paused = scValToNative(e.val()) === true;
    }
    const now = Math.floor(Date.now() / 1000);
    for (let i = 0; i < unitIds.length; i += 200) { // the network's limit of keys per request
      const keys = unitIds.slice(i, i + 200).map((id) => unitKey(contractId, id));
      const res = await retry(() => server().getLedgerEntries(...keys));
      for (const entry of res.entries) {
        const data = entry.val.contractData();
        const id = String((scValToNative(data.key()) as unknown[])[1]);
        const u = scValToNative(data.val()) as Record<string, unknown>;
        out.units[id] = {
          number: Number(u.number), floor: Number(u.floor), price: String(u.price), currency: String(u.currency), shares: Number(u.shares),
          sold: Number(u.sold), held: !!u.held_by && Number(u.held_until) > now, paused: u.paused === true,
        };
      }
    }
    return out;
  } catch {
    return unread('unreachable');
  }
}

export async function overview(projectId: string) {
  const [row, wasmHash, units] = await Promise.all([contractOf(projectId), uploadedWasm(), unitsOf(projectId)]);
  const rows = units.map((p) => ({ p, terms: termsOf(p) }));
  const chain = row ? await readChain(row.contractId, rows.flatMap((r) => (r.terms ? [r.terms.unitId] : []))) : null;
  return {
    wasmHash, contract: row,
    chain: chain && { read: chain.read, version: chain.version, admin: chain.admin, pending: chain.pending, paused: chain.paused },
    units: rows.map(({ p, terms }) => {
      const onChain = terms ? chain?.units[terms.unitId] : undefined;
      return {
        unitId: String(p.unitCode ?? ''), price: p.price, currency: p.currency, shares: terms?.shares ?? 0,
        soldOnPlatform: p.status === 'sold' || Number(p.sharesSold) > 0, state: unitState(terms, onChain),
        chain: onChain ? { sold: onChain.sold, held: onChain.held, paused: onChain.paused } : null,
      };
    }),
  };
}

// ---- Purchases ----
/** What goes on chain in place of the platform's payment id: its SHA-256. One payment records one sale, ever. */
export const paymentHash = (paymentId: string) => createHash('sha256').update(paymentId).digest();
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Every purchase of a unit of this project: whole units from `ownerships`, shares from `share_holdings`. */
async function purchasesOf(projectId: string): Promise<Purchase[]> {
  const codeOf = new Map((await adminDb.collection('properties').where('projectId', '==', projectId).get()).docs.map((d) => [d.id, String(d.data().unitCode ?? '')]));
  const out: Purchase[] = [];
  for (const ids of chunks([...codeOf.keys()], 30)) { // the database's limit of values in one query
    const [owned, shares, moved] = await Promise.all(['ownerships', 'share_holdings', 'share_transfers'].map((c) => adminDb.collection(c).where('propertyId', 'in', ids).get()));
    for (const [snap, kind] of [[owned, 'whole'], [shares, 'shares'], [moved, 'resale']] as const) {
      for (const d of snap.docs) {
        const x = d.data();
        const unitId = codeOf.get(String(x.propertyId)) ?? '';
        if (!unitId) continue;
        const resale = kind === 'resale';
        out.push({
          paymentId: d.id, unitId, username: String((resale ? x.buyerName : x.username) ?? ''), uid: String((resale ? x.toUid : x.uid) ?? ''),
          count: kind === 'whole' ? 1 : Number(x.shares) || 0, amount: Number(x.amount) || 0, status: String(x.status ?? ''),
          ...(resale ? { resale: { fromUid: String(x.fromUid ?? ''), fromName: String(x.fromName ?? '') } } : {}),
        });
      }
    }
  }
  return out.sort((a, b) => a.unitId.localeCompare(b.unitId, 'en', { numeric: true }));
}

const entryKey = (contractId: string, parts: xdr.ScVal[]) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(contractId).toScAddress(), key: vec(parts), durability: xdr.ContractDataDurability.persistent(),
}));

/** The chain's record of each payment, by payment hash. Throws when the network does not answer: "unknown" is never "not recorded". */
async function readRecords(contractId: string, purchases: Purchase[]): Promise<Map<string, ChainSale>> {
  const out = new Map<string, ChainSale>();
  for (const part of chunks(purchases, 200)) {
    const keys = part.map((p) => entryKey(contractId, [sym(p.resale ? 'Transfer' : 'Sale'), xdr.ScVal.scvBytes(paymentHash(p.paymentId))]));
    const res = await retry(() => server().getLedgerEntries(...keys));
    for (const entry of res.entries) {
      const data = entry.val.contractData();
      const hash = Buffer.from((scValToNative(data.key()) as unknown[])[1] as Uint8Array).toString('hex');
      const s = scValToNative(data.val()) as Record<string, unknown>;
      out.set(hash, { unitId: String(s.unit_id), count: Number(s.count), void: s.void === true });
    }
  }
  return out;
}

/** The wallet the seller of a resale holds the shares in: one of those they paid from that holds enough on chain. */
async function sellerWallet(contractId: string, all: Purchase[], sale: Purchase): Promise<string | null> {
  const got = all.filter((p) => p.uid === sale.resale!.fromUid && p.unitId === sale.unitId && p.status === 'confirmed');
  const wallets = new Set<string>();
  for (const p of got) {
    const w = await payerOf(p.paymentId);
    if (w) wallets.add(w);
  }
  if (!wallets.size) return null;
  const res = await retry(() => server().getLedgerEntries(...[...wallets].map((w) => entryKey(contractId, [sym('Holding'), str(sale.unitId), new Address(w).toScVal()]))));
  for (const entry of res.entries) {
    const data = entry.val.contractData();
    if (Number(scValToNative(data.val())) >= sale.count) return String((scValToNative(data.key()) as unknown[])[2]);
  }
  return null;
}

/** Asks the network about this project's transactions that were sent and never answered, so nothing stays half recorded. */
async function settlePending(projectId: string) {
  const open = await txs().where('projectId', '==', projectId).where('status', '==', 'PENDING').get();
  for (const d of open.docs.slice(0, 10)) await actionStatus(d.id);
}

export async function salesOverview(projectId: string) {
  await settlePending(projectId);
  const [row, purchases] = await Promise.all([contractOf(projectId), purchasesOf(projectId)]);
  if (!row) return { read: 'ok' as const, sales: [] };
  const state = await readChain(row.contractId, [...new Set(purchases.map((p) => p.unitId))]);
  if (state.read !== 'ok') return { read: state.read, sales: [] };
  let chain: Map<string, ChainSale>;
  try { chain = await readRecords(row.contractId, purchases); } catch { return { read: 'unreachable' as const, sales: [] }; }
  const sales = purchases.flatMap((p) => {
    const s = saleState(p.status, chain.get(paymentHash(p.paymentId).toString('hex')));
    return s ? [{ paymentId: p.paymentId, unitId: p.unitId, username: p.username, count: p.count, amount: p.amount, from: p.resale?.fromName ?? '', resale: !!p.resale, state: s, unitMissing: !state.units[p.unitId] }] : [];
  });
  return { read: 'ok' as const, sales };
}

/** The Stellar address the buyer paid from, as Pi reports it for the payment. */
async function payerOf(paymentId: string): Promise<string | null> {
  const key = process.env.PI_API_KEY;
  if (!key) return null;
  const res = await fetch(`https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: `Key ${key}` }, cache: 'no-store' });
  if (!res.ok) return null;
  const from = (await res.json())?.from_address;
  return typeof from === 'string' && isAdminAddress(from) ? from : null;
}

/** Writes the chain's receipt on the public contract of a purchase, which /verify/[id] and its QR code show. */
async function noteOnContract(paymentId: string, fields: Record<string, unknown>) {
  const ref = adminDb.collection('contracts').doc(paymentId);
  if ((await ref.get()).exists) await ref.update(fields);
}

export type BuildInput = { op: Op; projectId: string; source: string; unitIds?: string[]; paused?: boolean; address?: string; wasm?: string; paymentId?: string };
export type BuildResult =
  | { ok: false; error: 'no_project' | 'no_contract' | 'has_contract' | 'no_wasm' | 'bad_wasm' | 'bad_units' | 'bad_address' | 'bad_purchase' | 'no_buyer_wallet' | 'seller_not_recorded' | 'source_not_found' | 'unreachable' }
  | { ok: false; error: 'refused'; contractError: string | null; message: string }
  | { ok: true; hash: string; xdr: string; fee: string };

type Prepared = { op: xdr.Operation; contractId: string; wasmHash: string; summary: string; paymentId?: string };

async function prepare(i: BuildInput): Promise<Prepared | Exclude<BuildResult, { ok: true }>> {
  const project = (await adminDb.collection('projects').doc(i.projectId).get()).data();
  if (!project) return { ok: false, error: 'no_project' };
  const row = await contractOf(i.projectId);
  if (i.op === 'upload') {
    const wasm = readWasm(i.wasm);
    if (!wasm) return { ok: false, error: 'bad_wasm' };
    const wasmHash = createHash('sha256').update(wasm).digest('hex');
    return { op: Operation.uploadContractWasm({ wasm: Buffer.from(wasm) }), contractId: '', wasmHash, summary: wasmHash };
  }
  if (i.op === 'deploy') {
    if (row) return { ok: false, error: 'has_contract' };
    const wasmHash = await uploadedWasm();
    if (!wasmHash) return { ok: false, error: 'no_wasm' };
    const op = Operation.createCustomContract({ address: new Address(i.source), wasmHash: Buffer.from(wasmHash, 'hex'), constructorArgs: [new Address(i.source).toScVal(), str(String(project.shortCode))] });
    return { op, contractId: '', wasmHash, summary: String(project.shortCode) };
  }
  if (!row) return { ok: false, error: 'no_contract' };
  const call = (fn: string, args: xdr.ScVal[], summary: string): Prepared => ({ op: new Contract(row.contractId).call(fn, ...args), contractId: row.contractId, wasmHash: row.wasmHash, summary });
  const flag = i.paused === true;
  switch (i.op) {
    case 'register': case 'update': case 'unit_pause': {
      const ids = [...new Set(i.unitIds ?? [])];
      if (!ids.length || ids.length > (i.op === 'register' ? MAX_BATCH : 1)) return { ok: false, error: 'bad_units' };
      // The values come from the platform's own records, never from the request.
      const byCode = new Map((await unitsOf(i.projectId)).map((p) => [String(p.unitCode), termsOf(p)]));
      const terms = ids.map((id) => byCode.get(id));
      if (!terms.every((t): t is UnitTerms => !!t)) return { ok: false, error: 'bad_units' };
      if (i.op === 'unit_pause') return call('set_unit_paused', [str(ids[0]), xdr.ScVal.scvBool(flag)], `${ids[0]} ${flag}`);
      if (i.op === 'update') return call('update', [termsScVal(terms[0])], ids[0]);
      return call('register', [vec(terms.map(termsScVal))], ids.join(', '));
    }
    case 'pause': return call('set_paused', [xdr.ScVal.scvBool(flag)], String(flag));
    case 'propose': {
      const to = (i.address ?? '').trim();
      if (!isAdminAddress(to)) return { ok: false, error: 'bad_address' };
      return call('propose_admin', [new Address(to).toScVal()], to);
    }
    case 'accept': return call('accept_admin', [], i.source);
    case 'cancel_admin': return call('cancel_admin', [], '');
    case 'record_sale': case 'void_sale': case 'transfer': case 'void_transfer': {
      // The unit, the count and both wallets come from the platform's records, Pi and the chain, never from the request.
      const all = await purchasesOf(i.projectId);
      const resale = i.op === 'transfer' || i.op === 'void_transfer';
      const purchase = all.find((p) => p.paymentId === i.paymentId && !!p.resale === resale);
      if (!purchase) return { ok: false, error: 'bad_purchase' };
      const hash = xdr.ScVal.scvBytes(paymentHash(purchase.paymentId));
      const done = (x: Prepared): Prepared => ({ ...x, paymentId: purchase.paymentId });
      if (i.op === 'void_sale' || i.op === 'void_transfer') return done(call(i.op, [hash], purchase.unitId));
      if (purchase.status !== 'confirmed' || purchase.count < 1) return { ok: false, error: 'bad_purchase' };
      try {
        const buyer = await payerOf(purchase.paymentId);
        if (!buyer) return { ok: false, error: 'no_buyer_wallet' };
        const summary = `${purchase.unitId} x${purchase.count}`;
        const tail = [new Address(buyer).toScVal(), u32(purchase.count), hash];
        if (!resale) return done(call('record_sale', [str(purchase.unitId), ...tail], summary));
        const seller = await sellerWallet(row.contractId, all, purchase);
        if (!seller) return { ok: false, error: 'seller_not_recorded' };
        return done(call('transfer', [str(purchase.unitId), new Address(seller).toScVal(), ...tail], summary));
      } catch {
        return { ok: false, error: 'unreachable' };
      }
    }
  }
}

/** Builds and simulates one action with `source` as signer and fee payer, and remembers its hash. Nothing is sent. */
export async function buildAction(i: BuildInput, by: string): Promise<BuildResult> {
  const p = await prepare(i);
  if ('ok' in p) return p;
  try {
    const s = server();
    let account;
    try { account = await retry(() => s.getAccount(i.source)); } catch (e) {
      return { ok: false, error: /not found/i.test(String((e as Error)?.message ?? e)) ? 'source_not_found' : 'unreachable' };
    }
    const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: net.passphrase }).addOperation(p.op).setTimeout(VALID_SECONDS).build();
    const sim = await retry(() => s.simulateTransaction(tx));
    if (!rpc.Api.isSimulationSuccess(sim)) {
      const message = rpc.Api.isSimulationError(sim) ? String(sim.error).slice(0, 600) : '';
      return { ok: false, error: 'refused', contractError: projectErrorName(message), message };
    }
    const built = rpc.assembleTransaction(tx, sim).build();
    const hash = built.hash().toString('hex');
    const contractId = i.op === 'deploy' && sim.result?.retval ? String(scValToNative(sim.result.retval)) : p.contractId;
    await txs().doc(hash).set({ projectId: i.projectId, op: i.op, source: i.source, contractId, wasmHash: p.wasmHash, summary: p.summary, ...(p.paymentId ? { paymentId: p.paymentId } : {}), by, at: new Date().toISOString(), status: 'BUILT', error: '' });
    return { ok: true, hash, xdr: built.toXDR(), fee: built.fee };
  } catch {
    return { ok: false, error: 'unreachable' };
  }
}

export type SendResult = { ok: false; error: 'unknown_tx' | 'bad_signature' | 'unreachable' | 'rejected' } | { ok: true; op: Op; projectId: string; status: TxStatus };

/** Sends a signed transaction only if it is exactly one that was built here: a signature does not change the hash. */
export async function sendAction(signed: string): Promise<SendResult> {
  let tx;
  try { tx = TransactionBuilder.fromXDR(signed, net.passphrase); } catch { return { ok: false, error: 'unknown_tx' }; }
  if (!(tx instanceof Transaction)) return { ok: false, error: 'unknown_tx' };
  const hash = tx.hash();
  const ref = txs().doc(hash.toString('hex'));
  const rec = (await ref.get()).data();
  if (!rec || rec.source !== tx.source) return { ok: false, error: 'unknown_tx' };
  const key = Keypair.fromPublicKey(tx.source);
  if (!tx.signatures.some((s) => key.verify(hash, s.signature()))) return { ok: false, error: 'bad_signature' };
  let sent;
  try { sent = await server().sendTransaction(tx); } catch { return { ok: false, error: 'unreachable' }; }
  if (sent.status === 'TRY_AGAIN_LATER') return { ok: false, error: 'unreachable' };
  if (sent.status === 'ERROR') { await ref.update({ status: 'ERROR' }); return { ok: false, error: 'rejected' }; }
  await ref.update({ status: 'PENDING' });
  return { ok: true, op: rec.op, projectId: rec.projectId, status: 'PENDING' };
}

/** The network's answer for a sent transaction. A successful upload or deploy is recorded here, and only from here. */
export async function actionStatus(hash: string): Promise<{ status: TxStatus | 'BUILT'; error: string } | null> {
  const ref = txs().doc(hash);
  const rec = (await ref.get()).data();
  if (!rec) return null;
  if (rec.status === 'BUILT' || isFinalStatus(rec.status)) return { status: rec.status, error: String(rec.error ?? '') };
  const s = await readStatus(hash);
  if (s.read !== 'ok' || s.status === 'NOT_FOUND') return { status: 'PENDING', error: '' };
  if (s.status === 'SUCCESS') {
    if (rec.op === 'upload') await contracts().doc('_wasm').set({ hash: rec.wasmHash, at: new Date().toISOString(), by: rec.by });
    if (rec.op === 'record_sale' || rec.op === 'transfer') await noteOnContract(rec.paymentId, { chainRecord: { network: 'pi-testnet', contractId: rec.contractId, hash, at: new Date().toISOString() } });
    if (rec.op === 'void_sale' || rec.op === 'void_transfer') await noteOnContract(rec.paymentId, { 'chainRecord.voidHash': hash });
    if (rec.op === 'deploy' && isContractId(rec.contractId)) await contracts().doc(rec.projectId).set({ contractId: rec.contractId, wasmHash: rec.wasmHash, admin: rec.source, network: 'pi-testnet', at: new Date().toISOString(), by: rec.by });
  }
  await ref.update({ status: s.status, ledger: s.ledger, error: s.error });
  return { status: s.status, error: s.error };
}
