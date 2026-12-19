'use client';
// The browser wallet the admin is connected to, shared by every card (one connection, one address). The extension is loaded only when the person presses
// "connect", and the wallet asks its own approval. Nothing private is ever held here: only the public address and the state.
import { connectWallet, type ConnectResult, type FreighterLike } from '@/lib/wallet-adapter';

export type WalletState = { status: 'idle' | 'connecting' | 'connected' | 'failed'; address: string; reason: string };
let state: WalletState = { status: 'idle', address: '', reason: '' };
let api: FreighterLike | null = null;
const listeners = new Set<() => void>();
const set = (s: WalletState) => { state = s; listeners.forEach((l) => l()); };

export const subscribeWallet = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getWallet = (): WalletState => state;
export const serverWallet = (): WalletState => ({ status: 'idle', address: '', reason: '' });
export const walletApi = (): FreighterLike | null => api;

export async function connectBrowserWallet(): Promise<ConnectResult> {
  set({ status: 'connecting', address: '', reason: '' });
  try {
    const m = await import('@stellar/freighter-api');
    api = ((m as { default?: unknown }).default ?? m) as unknown as FreighterLike;
  } catch { api = null; }
  const r = await connectWallet(api);
  if (r.ok) set({ status: 'connected', address: r.address, reason: '' });
  else set({ status: 'failed', address: r.address ?? '', reason: r.reason });
  return r;
}
export function disconnectBrowserWallet(): void { api = null; set({ status: 'idle', address: '', reason: '' }); }
