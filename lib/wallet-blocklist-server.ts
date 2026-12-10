import 'server-only';
import { NextResponse } from 'next/server';
import { StrKey } from '@stellar/stellar-sdk';
import { adminDb } from '@/lib/firebase-admin';
import { MAX_ENTRIES, cleanEntries, cleanReason, normalizeAddress, type BlockEntry } from '@/lib/wallet-gate';

// settings/walletBlocklist { entries }: written by the admin route only (owner). The list is read fail closed: an unreadable list never lets a wallet through.
const ref = () => adminDb.collection('settings').doc('walletBlocklist');

/** True only for a real key or contract address (the checksum is checked, not just the shape). */
export const isRealAddress = (a: string): boolean => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a);

/** The list, or null when it could not be read. */
export async function getBlocklist(): Promise<BlockEntry[] | null> {
  try { return cleanEntries((await ref().get()).data()?.entries); } catch { return null; }
}

export type ChangeResult = 'added' | 'same' | 'removed' | 'absent' | 'full';
export type Change = { kind: 'add'; address: string; reason: string; by: string } | { kind: 'remove'; address: string };

/** Adds or removes one wallet in one transaction. Adding a wallet that is already listed changes nothing ('same'). */
export async function changeBlocklist(c: Change): Promise<ChangeResult> {
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref());
    const list = cleanEntries(snap.data()?.entries);
    const has = list.some((e) => e.address === c.address);
    if (c.kind === 'remove') {
      if (!has) return 'absent';
      tx.set(ref(), { entries: list.filter((e) => e.address !== c.address) });
      return 'removed';
    }
    if (has) return 'same';
    if (list.length >= MAX_ENTRIES) return 'full';
    tx.set(ref(), { entries: [...list, { address: c.address, reason: cleanReason(c.reason), by: c.by, at: new Date().toISOString() }] });
    return 'added';
  });
}

/**
 * For routes that take a wallet: the response to send back when one of the addresses is blocked, or null when they may go on.
 * Things that are not wallet addresses are ignored. A list that can not be read blocks (503), like the verification gate.
 */
export async function walletBlock(addresses: readonly unknown[]): Promise<NextResponse | null> {
  const H = { 'Cache-Control': 'no-store' };
  const wanted = addresses.map(normalizeAddress).filter((a): a is string => a !== null);
  if (wanted.length === 0) return null;
  const list = await getBlocklist();
  if (list === null) return NextResponse.json({ error: 'Try again' }, { status: 503, headers: H });
  if (wanted.some((a) => list.some((e) => e.address === a))) return NextResponse.json({ error: 'This wallet can not be used', code: 'wallet_blocked' }, { status: 403, headers: H });
  return null;
}
