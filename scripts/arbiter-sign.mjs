// Distributed signing on Pi TESTNET: every arbiter signs on his own device, with his own key, and nobody shares a secret.
//   1) coordinator:  node scripts/arbiter-sign.mjs prepare <contractId> <function> '<args json>' --signers G1,G2 --source G... --out request.json [--ledgers 2880]
//   2) each arbiter: node scripts/arbiter-sign.mjs show request.json            (read what you are about to approve)
//                    ARB=S... node scripts/arbiter-sign.mjs sign request.json --key ARB --out sig-me.json --yes
//   3) coordinator:  node scripts/arbiter-sign.mjs check request.json sig-*.json  (who signed, who is missing; no network)
//                    SRC=S... node scripts/arbiter-sign.mjs submit request.json sig-*.json --source SRC [--dry-run]
// The request has no secret and a signature file holds only that arbiter's own entry. Arguments are as in arbiter-invoke.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { Account, StrKey, TransactionBuilder, rpc } from '@stellar/stellar-sdk';
import { NETWORK, buildArgs, loadKeypairs } from './arbiter-lib.mjs';
import { describeRequest, makeRequest, mergeSignatures, readRequest, rebuildTx, signRequest } from './arbiter-dist.mjs';
import { Contract } from '@stellar/stellar-sdk';

const H = 'https://api.testnet.minepi.com';
const argv = process.argv.slice(2);
const cmd = argv[0];
const flag = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1] ?? null; };
const has = (n) => argv.includes(n);
const fail = (m) => { console.error('error: ' + m); process.exit(1); };
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
const short = (e) => `code=${e.code || '-'} status=${e.response?.status ?? '-'} msg=${String(e.message).slice(0, 100)}`;
const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { fail(`cannot read ${p} as JSON`); } };
const FEE = process.env.INCLUSION_FEE || '200000';
// the positional files: everything after the command that is not a flag or a flag value
const files = () => { const out = []; for (let i = 1; i < argv.length; i++) { if (argv[i].startsWith('--')) { if (!['--dry-run', '--yes'].includes(argv[i])) i++; continue; } out.push(argv[i]); } return out; };

const retry = async (label, f, n = 5) => {
  for (let i = 1; ; i++) {
    try { const r = await f(); console.log(label, 'ok'); return r; }
    catch (e) { console.log(label, 'try', i, 'failed', short(e)); if (i >= n) fail(label + ' failed ' + n + ' times'); await wait(4000); }
  }
};
const latestLedger = () => retry('ledger', async () => { const r = await fetch(H + '/', { signal: AbortSignal.timeout(15000) }); const j = await r.json(); if (!Number.isInteger(j.history_latest_ledger)) throw new Error('no ledger number'); return j.history_latest_ledger; });
const show = (req) => {
  const d = describeRequest(req);
  console.log(`request: ${d.id}\ncontract: ${d.contractId}\nfunction: ${d.fn}`);
  d.args.forEach((a, i) => console.log(`  arg ${i + 1}: ${a}`));
  console.log(`pays the fee: ${d.source}\nneeds signatures of:\n${d.needed.map((a) => '  ' + a).join('\n') || '  (none)'}\nsignatures valid until ledger ${d.validUntilLedger}`);
};

if (cmd === 'prepare') {
  const [, contractId, fn, argsJson] = argv;
  if (!contractId || !fn || !argsJson || !flag('--signers') || !flag('--source') || !flag('--out')) fail('usage: prepare <contractId> <function> <args json> --signers G1,G2 --source G... --out request.json');
  if (!StrKey.isValidContract(contractId)) fail('the contract id is not valid');
  if (!/^[a-z_][a-z0-9_]{0,31}$/.test(fn)) fail('the function name is not valid');
  const signers = flag('--signers').split(',');
  const source = flag('--source');
  if (!StrKey.isValidEd25519PublicKey(source) || !signers.every((s) => StrKey.isValidEd25519PublicKey(s))) fail('--signers and --source are public addresses (G...), never secrets');
  let args;
  try { args = buildArgs(JSON.parse(argsJson), signers); } catch (e) { fail(e.message); }
  const ledgers = Number(flag('--ledgers') ?? 2880);
  if (!Number.isInteger(ledgers) || ledgers < 60 || ledgers > 100000) fail('--ledgers is between 60 and 100000 (about 5 seconds each)');
  const server = new rpc.Server(NETWORK.rpc, { timeout: 90000 });
  const acct = await retry('getAccount', () => server.getAccount(source));
  const tx = new TransactionBuilder(acct, { fee: FEE, networkPassphrase: NETWORK.passphrase }).addOperation(new Contract(contractId).call(fn, ...args)).setTimeout(300).build();
  const sim = await retry('simulate', () => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) fail('the contract refused the call: ' + sim.error);
  const prepared = rpc.assembleTransaction(tx, sim).build();
  const ledger = await latestLedger();
  const req = makeRequest({ tx: prepared, source, validUntilLedger: ledger + ledgers });
  writeFileSync(flag('--out'), JSON.stringify(req, null, 2) + '\n');
  console.log(`wrote ${flag('--out')}: send it to each signer. It holds no secret.`);
  show(readRequest(req));
} else if (cmd === 'show') {
  const [p] = files(); if (!p) fail('usage: show request.json');
  try { show(readRequest(readJson(p))); } catch (e) { fail(e.message); }
} else if (cmd === 'sign') {
  const [p] = files(); if (!p || !flag('--key') || !flag('--out')) fail('usage: sign request.json --key VARNAME --out sig.json --yes');
  let req, kp;
  try { req = readRequest(readJson(p)); kp = loadKeypairs([flag('--key')], process.env)[0]; } catch (e) { fail(e.message); }
  show(req);
  if (!has('--yes')) fail('read the call above; run again with --yes to sign it with your key');
  const ledger = await latestLedger();
  if (ledger >= req.validUntilLedger) fail('this request has already expired: ask for a new one');
  let sig;
  try { sig = await signRequest(req, kp); } catch (e) { fail(e.message); }
  writeFileSync(flag('--out'), JSON.stringify(sig, null, 2) + '\n');
  console.log(`signed as ${sig.signer}: wrote ${flag('--out')} (it holds only your signed entry)`);
} else if (cmd === 'check' || cmd === 'submit') {
  const [p, ...sp] = files(); if (!p) fail(`usage: ${cmd} request.json sig1.json sig2.json ...`);
  let req, merged;
  try { req = readRequest(readJson(p)); merged = mergeSignatures(req, sp.map(readJson)); } catch (e) { fail(e.message); }
  console.log('signed (each signature was checked cryptographically against its own address and this exact call):\n' + (merged.signed.map((a) => '  ✓ ' + a).join('\n') || '  (nobody)'));
  console.log('still missing (the contract needs only its threshold, so some may stay missing):\n' + (merged.missing.map((a) => '  ' + a).join('\n') || '  (none)'));
  if (cmd === 'check') process.exit(0);
  if (!flag('--source')) fail('submit needs --source VARNAME (the key that pays the fee)');
  let source; try { source = loadKeypairs([flag('--source')], process.env)[0]; } catch (e) { fail(e.message); }
  if (source.publicKey() !== req.source) fail('the request was prepared for another fee payer: ' + req.source);
  if (has('--dry-run')) { rebuildTx(req, merged.auth, new Account(source.publicKey(), '1'), FEE); console.log('dry run: the call builds, nothing was sent'); process.exit(0); }
  const server = new rpc.Server(NETWORK.rpc, { timeout: 90000 });
  const ledger = await latestLedger();
  if (ledger >= req.validUntilLedger) fail('the signatures have expired: prepare a new request');
  const acct = await retry('getAccount', () => server.getAccount(source.publicKey()));
  const rebuilt = rebuildTx(req, merged.auth, acct, FEE);
  const sim = await retry('simulate', () => server.simulateTransaction(rebuilt));
  if (rpc.Api.isSimulationError(sim)) fail('the signed call was refused (too few signatures, or a bad one): ' + sim.error);
  const finalTx = rpc.assembleTransaction(rebuilt, sim).build();
  finalTx.sign(source);
  const hash = finalTx.hash().toString('hex');
  console.log('tx hash', hash);
  let sent = null;
  for (let i = 1; i <= 5 && !sent; i++) { try { sent = await server.sendTransaction(finalTx); console.log('send', sent.status); } catch (e) { console.log('send try', i, 'failed', short(e)); await wait(4000); } }
  if (sent && sent.status === 'ERROR') fail('the network refused the transaction');
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(H + '/transactions/' + hash, { signal: AbortSignal.timeout(15000) });
      if (r.status === 200) { const j = await r.json(); console.log(j.successful ? 'RESULT=ok' : 'RESULT=failed'); process.exit(j.successful ? 0 : 1); }
    } catch { /* again */ }
    await wait(3000);
  }
  fail('not seen after 3 minutes: check ' + hash);
} else fail('commands: prepare | show | sign | check | submit');
