// Pure helpers for the arbiter signing screen that the browser also uses. They import nothing: the checks of scripts/arbiter-dist.mjs use node:crypto and stay on the server
// (lib/arbiter-request.ts), so a client component must import from here, never from there.

/** Every top-level JSON value in a pasted text: one array of files, one file, or several files one after the other. Null when the text is not JSON. */
export function parseJsonValues(text: string): unknown[] | null {
  const t = text.trim();
  if (!t) return [];
  try { const v = JSON.parse(t); return Array.isArray(v) ? v : [v]; } catch { /* several objects in a row */ }
  const out: unknown[] = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') { if (depth === 0) start = i; depth++; }
    else if (c === '}') { depth--; if (depth < 0) return null; if (depth === 0) { try { out.push(JSON.parse(t.slice(start, i + 1))); } catch { return null; } } }
    else if (depth === 0 && !/\s/.test(c) && c !== ',') return null;
  }
  return depth === 0 ? out : null;
}

/** The commands an arbiter runs on his own computer: he reads what he approves, then signs with the secret held in HIS environment variable. */
export function arbiterCommands(address: string, n: number): { show: string; sign: string; file: string } {
  const file = `sig-${address.slice(0, 4)}${address.slice(-4)}.json`;
  return {
    file,
    show: 'node scripts/arbiter-sign.mjs show request.json',
    sign: `ARB${n}=$(stellar keys secret <IDENTITY>) node scripts/arbiter-sign.mjs sign request.json --key ARB${n} --out ${file} --yes`,
  };
}
