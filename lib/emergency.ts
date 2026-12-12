import { isContractId, signedCallCommands, validAlias, type EscrowConfig, type SigningMode } from '@/lib/escrow-config';

// The emergency stop: the commands that pause a contract, resume it, pause one token, or lower the caps of a token. Each one needs the arbiter quorum (the contract
// checks the signatures before it changes anything, see docs/AUDIT-SURFACE.md), so the commands are built for the signing flow the owner already uses.
// A pause stops only what is NEW (new deals, new deposits, new transfers): money already in a deal and every way out of it keeps working.
// Pure: it builds text, holds no key and sends nothing.

export const ACTIONS = ['pause', 'resume', 'pause_token', 'resume_token', 'lower_caps', 'cancel_queue', 'cancel_token_queue'] as const;
export type Action = (typeof ACTIONS)[number];
export type ContractKind = 'deal' | 'shares';

export const needsToken = (a: Action): boolean => a === 'pause_token' || a === 'resume_token' || a === 'lower_caps' || a === 'cancel_token_queue';
/** Which actions the contract has: the shares contract can be paused, resumed, and have a waiting arbiter change cancelled, but has no tokens to pause. */
export const actionsFor = (kind: ContractKind): Action[] => (kind === 'deal' ? [...ACTIONS] : ['pause', 'resume', 'cancel_queue']);

const AMOUNT = /^[1-9][0-9]{0,29}$/;

/** The arbiters chosen to sign, kept in the order of the contract's list: exactly `threshold` distinct members of it, or null. */
export function pickSigners(arbiters: string[], threshold: number, chosen: string[]): string[] | null {
  const set = new Set(chosen);
  if (set.size !== chosen.length || chosen.length !== threshold || !chosen.every((a) => arbiters.includes(a))) return null;
  return arbiters.filter((a) => set.has(a));
}

export type EmergencyInput = {
  action: Action; kind: ContractKind; cfg: EscrowConfig; contractId: string; token?: string; perDeal?: string; total?: string;
  alias: string; mode: SigningMode; aliases?: string[];
  /** Who signs, when it is not the first `threshold` arbiters of the list (one of them may not be reachable). */
  signers?: string[];
};

/** The command lines for the action, or null when something is missing or not valid (a wrong action for the contract, a bad address, a cap that is not a whole number). */
export function emergencyCommands(i: EmergencyInput): string[] | null {
  if (!actionsFor(i.kind).includes(i.action) || !isContractId(i.contractId) || !validAlias(i.alias)) return null;
  const picked = i.signers ? pickSigners(i.cfg.arbiters, i.cfg.threshold, i.signers) : null;
  if (i.signers && !picked) return null;
  const cfg = picked ? { arbiters: picked, threshold: i.cfg.threshold } : i.cfg;
  const S = ['vec:address', '@signers'];
  if (i.action === 'pause' || i.action === 'resume') {
    return signedCallCommands(cfg, i.contractId, 'set_paused', JSON.stringify([['bool', i.action === 'pause'], S]), i.alias, i.mode, i.aliases);
  }
  if (i.action === 'cancel_queue') return signedCallCommands(cfg, i.contractId, 'cancel_arbiters', JSON.stringify([S]), i.alias, i.mode, i.aliases);
  if (!isContractId(i.token)) return null;
  if (i.action === 'cancel_token_queue') return signedCallCommands(cfg, i.contractId, 'cancel_token', JSON.stringify([['address', i.token], S]), i.alias, i.mode, i.aliases);
  if (i.action === 'pause_token' || i.action === 'resume_token') {
    return signedCallCommands(cfg, i.contractId, 'set_token_paused', JSON.stringify([['address', i.token], ['bool', i.action === 'pause_token'], S]), i.alias, i.mode, i.aliases);
  }
  if (!i.perDeal || !i.total || !AMOUNT.test(i.perDeal) || !AMOUNT.test(i.total) || BigInt(i.total) < BigInt(i.perDeal)) return null;
  return signedCallCommands(cfg, i.contractId, 'lower_caps', JSON.stringify([['address', i.token], ['i128', i.perDeal], ['i128', i.total], S]), i.alias, i.mode, i.aliases);
}

/** The words (keys of the screen dictionary) that say what the action does and what keeps working. */
export const effectKeys = (a: Action, k: ContractKind): { does: string; keeps: string | null } => ({
  does: `x_${a}_${k}`,
  keeps: a === 'pause' || a === 'pause_token' || a === 'lower_caps' ? `k_${a}_${k}` : null,
});
