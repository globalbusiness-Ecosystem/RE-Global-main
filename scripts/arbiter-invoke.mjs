// Calls a function of a contract on Pi TESTNET only, from your own computer: the signing keys are read from environment variables.
//   ARB1=S... SRC=S... node scripts/arbiter-invoke.mjs <contractId> <function> '<args json>' --signers ARB1,ARB2 --source SRC [--read] [--dry-run]
// Arguments: a JSON list of [type, value]. Types: address, i128 and u64 (as text), u32, bool, symbol, payee ({addr,bps}), vec:<type>.
// The value "@signers" stands for the addresses of the signing keys. --read only simulates and prints the answer (nothing is sent).
// Pi's RPC drops requests and answers some calls in a format the SDK cannot read, so: every call is retried, the ledger number and the
// transaction status come from Horizon, and the same signed transaction is re-sent if an answer is lost (the network accepts it once).
import { Account, Contract, StrKey, TransactionBuilder, rpc, scValToNative } from '@stellar/stellar-sdk';
import { NETWORK, buildArgs, loadKeypairs, signAuthEntries } from './arbiter-lib.mjs';

const H = 'https://api.testnet.minepi.com';
const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1] ?? null; };
const dry = argv.includes('--dry-run');
const read = argv.includes('--read');
const [contractId, fn, argsJson] = argv;
const fail = (m) => { console.error('error: ' + m); process.exit(1); };
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
const short = (e) => `code=${e.code || '-'} status=${e.response?.status ?? '-'} msg=${String(e.message).slice(0, 100)}`;

if (!contractId || !fn || !argsJson || !flag('--signers') || !flag('--source')) fail('usage: node scripts/arbiter-invoke.mjs <contractId> <function> <args json> --signers ARB1,ARB2 --source SRC [--read] [--dry-run]');
if (!StrKey.isValidContract(contractId)) fail('the contract id is not valid');
if (!/^[a-z_][a-z0-9_]{0,31}$/.test(fn)) fail('the function name is not valid');

let spec, signers, source;
try {
  spec = JSON.parse(argsJson);
  signers = loadKeypairs(flag('--signers').split(','), process.env);
  source = loadKeypairs([flag('--source')], process.env)[0];
} catch (e) { fail(e.message); }
const addrs = signers.map((k) => k.publicKey());
let args;
try { args = buildArgs(spec, addrs); } catch (e) { fail(e.message); }

console.log(`network: ${NETWORK.id}\ncontract: ${contractId}\nfunction: ${fn}\nsigners: ${addrs.join(', ')}\npays: ${source.publicKey()}`);
const FEE = process.env.INCLUSION_FEE || '200000';
const build = (acct) => new TransactionBuilder(acct, { fee: FEE, networkPassphrase: NETWORK.passphrase }).addOperation(new Contract(contractId).call(fn, ...args)).setTimeout(300).build();
if (dry) { build(new Account(source.publicKey(), '1')); console.log('dry run: the call builds, nothing was sent'); process.exit(0); }

const retry = async (label, f, n = 5) => {
  for (let i = 1; ; i++) {
    try { const r = await f(); console.log(label, 'ok'); return r; }
    catch (e) { console.log(label, 'try', i, 'failed', short(e)); if (i >= n) fail(label + ' failed ' + n + ' times'); await wait(4000); }
  }
};
const server = new rpc.Server(NETWORK.rpc, { timeout: 90000 });
const acct = await retry('getAccount', () => server.getAccount(source.publicKey()));
const tx = build(acct);
const sim1 = await retry('simulate', () => server.simulateTransaction(tx));
if (rpc.Api.isSimulationError(sim1)) fail('the contract refused the call: ' + sim1.error);
if (read) {
  const v = sim1.result?.retval;
  console.log('RESULT=' + JSON.stringify(v === undefined ? null : scValToNative(v), (_k, x) => (typeof x === 'bigint' ? x.toString() : x)));
  process.exit(0);
}
const prepared = rpc.assembleTransaction(tx, sim1).build();
const root = await retry('ledger', async () => { const r = await fetch(H + '/', { signal: AbortSignal.timeout(15000) }); const j = await r.json(); if (!Number.isInteger(j.history_latest_ledger)) throw new Error('no ledger number'); return j; });
const op = prepared.operations[0];
const signed = await signAuthEntries(op.auth ?? [], signers, root.history_latest_ledger + 100, NETWORK.passphrase);
let finalTx = prepared;
if ((op.auth ?? []).some((e) => e.credentials().switch().name === 'sorobanCredentialsAddress')) {
  // other arbiters signed their entries: build again with them, then simulate again so the resource numbers are right
  op.auth = signed;
  const rebuilt = TransactionBuilder.cloneFrom(prepared).clearOperations().addOperation(op).build();
  const sim2 = await retry('simulate again', () => server.simulateTransaction(rebuilt));
  if (rpc.Api.isSimulationError(sim2)) fail('the signed call was refused: ' + sim2.error);
  finalTx = rpc.assembleTransaction(rebuilt, sim2).build();
}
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
