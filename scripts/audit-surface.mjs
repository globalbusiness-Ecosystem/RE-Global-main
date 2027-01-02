// Writes docs/AUDIT-SURFACE.md and lib/audit-surface.generated.json (the admin screen reads the JSON) from the Rust source of the two contracts
// that hold money or shares. Run it after any change to a contract:
//   node scripts/audit-surface.mjs          writes both files
//   node scripts/audit-surface.mjs --check  exits 1 when a file on disk is out of date (nothing is written)
import { readFileSync, writeFileSync } from 'node:fs';
import { surfaceData, surfaceMarkdown } from './audit-surface-lib.mjs';

const CONTRACTS = [
  { name: 'Deal contract', path: 'contracts/deal/src/lib.rs' },
  { name: 'Shares contract', path: 'contracts/shares/src/lib.rs' },
  { name: 'Project register contract', path: 'contracts/project/src/lib.rs' },
].map((c) => ({ ...c, src: readFileSync(c.path, 'utf8') }));
const OUT = [
  ['docs/AUDIT-SURFACE.md', surfaceMarkdown(CONTRACTS)],
  ['lib/audit-surface.generated.json', JSON.stringify(surfaceData(CONTRACTS), null, 2) + '\n'],
];
if (process.argv.includes('--check')) {
  let stale = false;
  for (const [file, text] of OUT) {
    let now = '';
    try { now = readFileSync(file, 'utf8'); } catch { /* missing counts as stale */ }
    if (now !== text) { console.error(file + ' is out of date: run node scripts/audit-surface.mjs'); stale = true; }
  }
  if (stale) process.exit(1);
  console.log('docs and screen data are up to date');
} else {
  for (const [file, text] of OUT) { writeFileSync(file, text); console.log('wrote ' + file + ' (' + text.length + ' bytes)'); }
}
