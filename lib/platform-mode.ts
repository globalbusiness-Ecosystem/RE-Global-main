// One place that says how "real" the platform is. Pure: no server imports.
// Two keys, and the lower one wins:
//  - the CEILING is PLATFORM_MODE in Vercel (+ a redeploy). It is the emergency lock: if it says SANDBOX, nothing in the admin can open real money.
//  - the CHOSEN mode is set with the owner's button (lib/platform-mode-server.ts), only after the readiness list is clean and the owner has typed the confirmation.
// The mode in force is effectiveMode(ceiling, chosen). If the saved choice cannot be read, it is SANDBOX.
//
//  SANDBOX      test only. Nothing that pays real money may run. This is also what you get when PLATFORM_MODE is missing or misspelled.
//  SOFT_LAUNCH  a small, watched group of real users. Real-money steps are possible but each still needs its own switch.
//  LIVE         open to the public. Each real-money step still needs its own switch.
//
// The mode never switches a feature on by itself: it only allows a feature whose own switch is also on.

export const MODES = ['SANDBOX', 'SOFT_LAUNCH', 'LIVE'] as const;
export type PlatformMode = (typeof MODES)[number];

export const MODE_AR: Record<PlatformMode, string> = { SANDBOX: 'تجريبي (SANDBOX)', SOFT_LAUNCH: 'إطلاق محدود (SOFT_LAUNCH)', LIVE: 'مفتوح للجمهور (LIVE)' };

/** Anything that is not exactly one of the three modes (after trimming, upper-casing and treating - or space as _) is SANDBOX. */
export function parseMode(v: unknown): PlatformMode {
  const s = String(v ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  return (MODES as readonly string[]).includes(s) ? (s as PlatformMode) : 'SANDBOX';
}

export const platformMode = (): PlatformMode => parseMode(process.env.PLATFORM_MODE);

/** Real-money steps are never allowed in SANDBOX. */
export const realMoneyAllowed = (mode: PlatformMode): boolean => mode !== 'SANDBOX';

/** Paying a distribution needs a mode that allows real money AND its own switch (DISTRIBUTIONS_ENABLED=1). */
export const distributionsAllowed = (mode: PlatformMode, flag: unknown): boolean => realMoneyAllowed(mode) && flag === '1';

// ---- the two keys and the switch ----

export const modeRank = (m: PlatformMode): number => MODES.indexOf(m);

/** What really applies: the lower of the Vercel ceiling and the mode chosen with the button. */
export const effectiveMode = (ceiling: PlatformMode, chosen: PlatformMode): PlatformMode => (modeRank(chosen) <= modeRank(ceiling) ? chosen : ceiling);

/** The owner types this to open real money. */
export const CONFIRM_WORD = 'REAL MONEY';

export type SwitchReason = 'invalid' | 'same_mode' | 'above_ceiling' | 'not_ready' | 'no_ack' | 'not_confirmed';
export type SwitchInput = { ceiling: PlatformMode; chosen: PlatformMode; target: unknown; blocking: number; ack: unknown; confirm: unknown };

const isMode = (v: unknown): v is PlatformMode => typeof v === 'string' && (MODES as readonly string[]).includes(v);

/**
 * May the chosen mode change to `target`? Going down is always allowed (it is the stop button).
 * Going up needs: the Vercel ceiling to allow it, no blocking item left in the readiness list, the owner's acknowledgement, and the typed words.
 */
export function planSwitch(i: SwitchInput): { ok: true; target: PlatformMode; up: boolean } | { ok: false; reasons: SwitchReason[] } {
  if (!isMode(i.target)) return { ok: false, reasons: ['invalid'] };
  if (i.target === i.chosen) return { ok: false, reasons: ['same_mode'] };
  if (modeRank(i.target) < modeRank(i.chosen)) return { ok: true, target: i.target, up: false };
  const reasons: SwitchReason[] = [];
  if (modeRank(i.target) > modeRank(i.ceiling)) reasons.push('above_ceiling');
  if (!(i.blocking === 0)) reasons.push('not_ready');
  if (i.ack !== true) reasons.push('no_ack');
  if (i.confirm !== CONFIRM_WORD) reasons.push('not_confirmed');
  return reasons.length ? { ok: false, reasons } : { ok: true, target: i.target, up: true };
}
