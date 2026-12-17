// The rules of the admin's own confirmation dialog and notifications. Pure: no DOM, no network.
// They replace the browser's confirm / prompt / alert, which some in-app browsers block and which cannot say what is about to happen.

export type ConfirmOpts = {
  title: string;
  body?: string;
  confirmLabel?: string;
  /** Red button, and "Cancel" has the first focus so Enter alone never performs it. */
  danger?: boolean;
  /** Shows a text box for a reason. */
  reasonLabel?: string;
  requireReason?: boolean;
  /** The person must type exactly this (for example the amount or the name) before the button works. */
  typeToConfirm?: string;
};
export type ConfirmResult = { ok: boolean; reason: string };

export const MIN_REASON = 3;
export const MAX_REASON = 300;

export function canConfirm(o: ConfirmOpts, typed: string, reason: string): boolean {
  if (o.typeToConfirm && typed.trim() !== o.typeToConfirm.trim()) return false;
  if (o.requireReason && reason.trim().length < MIN_REASON) return false;
  return true;
}

/** Next index when Tab is pressed inside the dialog: it wraps, so focus never leaves. */
export function cycleIndex(current: number, count: number, backwards: boolean): number {
  if (count <= 0) return -1;
  if (current < 0) return backwards ? count - 1 : 0;
  return (current + (backwards ? -1 : 1) + count) % count;
}

export type Toast = { id: number; kind: 'ok' | 'error'; text: string };
export const MAX_TOASTS = 4;
export const toastMs = (kind: Toast['kind']): number => (kind === 'error' ? 8000 : 4000);

/** Adds a toast; the same text twice in a row is shown once, and only the newest MAX_TOASTS stay. */
export function pushToast(list: Toast[], t: Omit<Toast, 'id'>, id: number): Toast[] {
  const last = list[list.length - 1];
  if (last && last.kind === t.kind && last.text === t.text) return list;
  return [...list, { ...t, id }].slice(-MAX_TOASTS);
}
export const dropToast = (list: Toast[], id: number): Toast[] => list.filter((x) => x.id !== id);

export const errorText = (e: unknown): string => (e instanceof Error && e.message ? e.message : String(e ?? ''));
