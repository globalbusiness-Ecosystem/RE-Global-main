// Extends how long a contract's storage lives on Pi TESTNET only, from your own computer: the paying key is read from the environment.
//   DEPLOYER_SECRET=S... node scripts/ttl-extend.mjs --contract C... [--wasm <hash>] [--deal <number>] [--days 90] [--send]
// Without --send it only simulates and prints the fee (nothing is sent). Anyone can extend an entry; the account only pays the fee.
// Pi's RPC drops requests, so every call is retried and the status of the transaction comes from Horizon, like scripts/arbiter-invoke.mjs.
import { Keypair, Operation, SorobanDataBuilder, TransactionBuilder, rpc } from '@stellar/stellar-sdk';
import { NETWORK } from './arbiter-lib.mjs';
import { footprintKeys, ledgersFor, parseArgs } from './ttl-lib.mjs';

const H = 'https://api.testnet.minepi.com';
const FEE = process.env.INCLUSION_FEE || '200000'; // the network asks for an inclusion fee of 100000 stroops or more (the SDK default of 100 is refused as txInsufficientFee), the other scripts use the same default
const fail = (m) => { console.error('error: ' + m); process.exit(1); };
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
const short = (e) => `code=${e.code || '-'} status=${e.response?.status ?? '-'} msg=${String(e.message).slice(0, 100)}`;

let args;
try { args = parseArgs(process.argv.slice(2)); } catch (e) { fail(e.message); }
const secret = process.env.DEPLOYER_SECRET;
if (!secret) fail('set DEPLOYER_SECRET (the account that pays the fee)');
let payer;
try { payer = Keypair.fromSecret(secret); } catch { fail('DEPLOYER_SECRET is not a valid secret key'); }

const keys = footprintKeys(args);
const extendTo = ledgersFor(args.days);
console.log(`network: ${NETWORK.id}\ncontract: ${args.contract}${args.wasm ? '\nwasm: ' + args.wasm : ''}${args.deal ? '\ndeal: ' + args.deal : ''}\nextend to: ${args.days} days (${extendTo} ledgers)\npays: ${payer.publicKey()}\nmode: ${args.send ? 'SEND' : 'dry run (simulate only)'}`);

const retry = async (label, f, n = 5) => {
  for (let i = 1; ; i++) {
    try { const r = await f(); console.log(label, 'ok'); return r; }
    catch (e) { console.log(label, 'try', i, 'failed', short(e)); if (i >= n) fail(label + ' failed ' + n + ' times'); await wait(4000); }
  }
};
const server = new rpc.Server(NETWORK.rpc, { timeout: 90000 });
const acct = await retry('getAccount', () => server.getAccount(payer.publicKey()));
const tx = new TransactionBuilder(acct, { fee: FEE, networkPassphrase: NETWORK.passphrase })
  .setSorobanData(new SorobanDataBuilder().setReadOnly(keys).build())
  .addOperation(Operation.extendFootprintTtl({ extendTo }))
  .setTimeout(300).build();
const sim = await retry('simulate', () => server.simulateTransaction(tx));
if (rpc.Api.isSimulationError(sim)) fail('the network refused the extension (a smaller --days may be needed): ' + sim.error);
console.log('fee for the extension (stroops):', sim.minResourceFee);
if (!args.send) { console.log('dry run: nothing was sent. Add --send to extend.'); process.exit(0); }

const prepared = rpc.assembleTransaction(tx, sim).build();
prepared.sign(payer);
const hash = prepared.hash().toString('hex');
console.log('tx hash', hash);
let sent = null;
for (let i = 1; i <= 5 && !sent; i++) { try { sent = await server.sendTransaction(prepared); console.log('send', sent.status); } catch (e) { console.log('send try', i, 'failed', short(e)); await wait(4000); } }
if (sent && sent.status === 'ERROR') {
  const name = (f) => { try { return f(); } catch { return '-'; } };
  const er = sent.errorResult;
  console.log('why: transaction =', name(() => er.result().switch().name), '| operation =', name(() => er.result().results()[0].tr().switch().name), '| extend =', name(() => er.result().results()[0].tr().extendFootprintTtlResult().switch().name));
  console.log('raw:', name(() => er.toXDR('base64')));
  fail('the network refused the transaction');
}
for (let i = 0; i < 60; i++) {
  try {
    const r = await fetch(H + '/transactions/' + hash, { signal: AbortSignal.timeout(15000) });
    if (r.status === 200) { const j = await r.json(); console.log(j.successful ? 'RESULT=ok' : 'RESULT=failed'); process.exit(j.successful ? 0 : 1); }
  } catch { /* again */ }
  await wait(3000);
}
fail('not seen after 3 minutes: check ' + hash);
