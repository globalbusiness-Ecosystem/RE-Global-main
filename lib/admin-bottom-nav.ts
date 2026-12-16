// The bottom bar of the admin on a phone. With eight sections plus Security it would be nine cramped columns, so it shows the first few,
// keeps the open section visible, and puts the rest behind a "More" button. Pure: it only sorts ids.

export const MAX_PRIMARY = 4;

export function splitBottom(ids: string[], active: string, maxPrimary: number = MAX_PRIMARY): { primary: string[]; more: string[] } {
  const all = [...new Set(ids)];
  if (all.length <= maxPrimary) return { primary: all, more: [] };
  let primary = all.slice(0, maxPrimary);
  // the open section never hides behind "More": it takes the last place of the bar
  if (all.includes(active) && !primary.includes(active)) primary = [...primary.slice(0, maxPrimary - 1), active];
  return { primary, more: all.filter((id) => !primary.includes(id)) };
}
