// Writes docs/AUDIT-SURFACE.md from the Rust source of the two contracts that hold money or shares. Run it after any change to a contract:
//   node scripts/audit-surface.mjs          writes the file
//   node scripts/audit-surface.mjs --check  exits 1 when the file on disk is out of date (nothing is written)
import { readFileSync, writeFileSync } from 'node:fs';
import { surfaceMarkdown } from './audit-surface-lib.mjs';

const CONTRACTS = [
  { name: 'Deal contract', path: 'contracts/deal/src/lib.rs' },
  { name: 'Shares contract', path: 'contracts/shares/src/lib.rs' },
];
const text = surfaceMarkdown(CONTRACTS.map((c) => ({ ...c, src: readFileSync(c.path, 'utf8') })));
const target = 'docs/AUDIT-SURFACE.md';
if (process.argv.includes('--check')) {
  let now = '';
  try { now = readFileSync(target, 'utf8'); } catch { /* missing counts as stale */ }
  if (now !== text) { console.error(target + ' is out of date: run node scripts/audit-surface.mjs'); process.exit(1); }
  console.log(target + ' is up to date');
} else {
  writeFileSync(target, text);
  console.log('wrote ' + target + ' (' + text.length + ' bytes)');
}
