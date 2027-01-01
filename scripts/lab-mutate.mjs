// Mutation test of the security lab. It injects known bugs into a contract's source, one at a time, and checks that the lab FAILS for each.
// A bug the lab does not catch ("survived") means a scenario is missing. Run it from your own computer (it needs the Rust toolchain):
//   node scripts/lab-mutate.mjs                      all mutations in contracts/mutations/*.json
//   node scripts/lab-mutate.mjs --only quorum-of-one,fee-cap-600
//   node scripts/lab-mutate.mjs --list               only prints the list, runs nothing
// It edits the contract source in place for the length of one run, puts it back afterwards (also on Ctrl+C) and keeps a copy of
// the original in contracts/target/mutate-backup/, so a crash never leaves a bug in the code: the next run puts the original back first.
// It sends nothing, holds no key and never touches the network.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'contracts', 'mutations');
const BACKUP = join(ROOT, 'contracts', 'target', 'mutate-backup');
const argv = process.argv.slice(2);
const only = argv.includes('--only') ? String(argv[argv.indexOf('--only') + 1] || '').split(',').filter(Boolean) : null;

export function loadMutations() {
  return readdirSync(DIR).filter((f) => f.endsWith('.json')).sort().flatMap((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')));
}
/** The source with one mutation applied; throws when the text to replace is not there exactly once (so a mutation can not rot silently). */
export function applyMutation(source, m) {
  const n = source.split(m.find).length - 1;
  if (n !== 1) throw new Error(`mutation ${m.id}: the text to replace appears ${n} times, it must appear exactly once`);
  if (m.find === m.replace) throw new Error(`mutation ${m.id}: replace is the same as find`);
  return source.replace(m.find, () => m.replace);
}

const backupName = (file) => join(BACKUP, encodeURIComponent(file));
function restoreAll() {
  if (!existsSync(BACKUP)) return;
  for (const f of readdirSync(BACKUP)) {
    writeFileSync(join(ROOT, decodeURIComponent(f)), readFileSync(join(BACKUP, f)));
    rmSync(join(BACKUP, f));
  }
}

function runLab() {
  const r = spawnSync('cargo', ['test', '-p', 're-lab', '--locked'], { cwd: join(ROOT, 'contracts'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  if (/could not compile|error\[E\d+\]|error: aborting/.test(out)) return { verdict: 'broken', out };
  if (r.status === 0) return { verdict: 'survived', out };
  return { verdict: 'caught', out };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { // a plain `file://` join fails on a path with a space: nothing ran, and it exited 0
  mkdirSync(BACKUP, { recursive: true });
  restoreAll(); // a crash of an earlier run must never leave a bug in the code (even when this run does nothing)
  const all = loadMutations();
  const list = only ? all.filter((m) => only.includes(m.id)) : all;
  if (argv.includes('--list')) { for (const m of all) console.log(`${m.id.padEnd(28)} ${m.severity.padEnd(9)} ${m.why}`); process.exit(0); }
  if (list.length === 0) { console.error('STOPPED: no mutation selected'); process.exit(2); }
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { restoreAll(); process.exit(130); });
  process.on('exit', restoreAll);
  const results = [];
  for (const [i, m] of list.entries()) {
    const path = join(ROOT, m.file);
    const original = readFileSync(path, 'utf8');
    let verdict;
    try {
      const mutated = applyMutation(original, m);
      writeFileSync(backupName(m.file), original);
      writeFileSync(path, mutated);
      const t = Date.now();
      verdict = runLab().verdict;
      console.log(`[${i + 1}/${list.length}] ${m.id.padEnd(28)} ${verdict.toUpperCase().padEnd(9)} ${Math.round((Date.now() - t) / 1000)}s  ${m.why}`);
    } catch (e) { verdict = 'broken'; console.log(`[${i + 1}/${list.length}] ${m.id.padEnd(28)} BROKEN    ${e.message}`); }
    finally { writeFileSync(path, original); rmSync(backupName(m.file), { force: true }); }
    results.push({ ...m, verdict });
  }
  const bad = results.filter((r) => r.verdict !== 'caught');
  console.log(`\ncaught ${results.length - bad.length} of ${results.length}`);
  for (const r of bad) console.log(`  ${r.verdict === 'survived' ? 'NOT CAUGHT' : 'BROKEN MUTATION'}: ${r.id} (${r.severity}) - ${r.why}`);
  process.exit(bad.length ? 1 : 0);
}
