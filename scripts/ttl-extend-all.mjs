// Extends how long the storage of SEVERAL contracts lives on Pi TESTNET only, from your own computer: the paying key is read from the environment.
//   DEPLOYER_SECRET=S... node scripts/ttl-extend-all.mjs --contracts C...,C... [--days 90] [--send]
// For each contract it reads the wasm hash from the network, then extends the contract settings and its code. One transaction per contract, one after the other.
// Without --send it only simulates and prints each fee (nothing is sent). A contract that is already archived cannot be extended: it is reported, restore it first.
import { Contract, Keypair, Operation, SorobanDataBuilder, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk';
import { NETWORK } from './arbiter-lib.mjs';
import { ledgersFor, parseAllArgs, wasmHashOfData } from './ttl-lib.mjs';

const H = 'https://api.testnet.minepi.com';
const FEE = process.env.INCLUSION_FEE || '200000'; // the network asks for an inclusion fee of 100000 stroops or more (the SDK default of 100 is refused as txInsufficientFee), the other scripts use the same default
const fail = (m) => { console.error('error: ' + m); process.exit(1); };
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
const short = (e) => `code=${e.code || '-'} status=${e.response?.status ?? '-'} msg=${String(e.message).slice(0, 100)}`;
const tag = (c) => `${c.slice(0, 6)}...${c.slice(-4)}`;

let args;
try { args = parseAllArgs(process.argv.slice(2)); } catch (e) { fail(e.message); }
const secret = process.env.DEPLOYER_SECRET;
if (!secret) fail('set DEPLOYER_SECRET (the account that pays the fee)');
let payer;
try { payer = Keypair.fromSecret(secret); } catch { fail('DEPLOYER_SECRET is not a valid secret key'); }
const extendTo = ledgersFor(args.days);
console.log(`network: ${NETWORK.id}\ncontracts: ${args.contracts.length}\nextend to: ${args.days} days (${extendTo} ledgers)\npays: ${payer.publicKey()}\nmode: ${args.send ? 'SEND' : 'dry run (simulate only)'}`);

const server = new rpc.Server(NETWORK.rpc, { timeout: 90000 });
const retry = async (label, f, n = 5) => {
  for (let i = 1; ; i++) {
    try { return await f(); } catch (e) { console.log(label, 'try', i, 'failed', short(e)); if (i >= n) throw new Error(label + ' failed ' + n + ' times'); await wait(4000); }
  }
};

async function one(contract) {
  const res = await retry('read', () => server.getLedgerEntries(new Contract(contract).getFootprint()));
  const inst = res.entries[0];
  if (!inst || typeof inst.liveUntilLedgerSeq !== 'number') return 'archived';
  const wasm = wasmHashOfData(inst.val);
  const keys = [new Contract(contract).getFootprint()];
  if (wasm) keys.push(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasm, 'hex') })));
  const acct = await retry('getAccount', () => server.getAccount(payer.publicKey()));
  const tx = new TransactionBuilder(acct, { fee: FEE, networkPassphrase: NETWORK.passphrase })
    .setSorobanData(new SorobanDataBuilder().setReadOnly(keys).build())
    .addOperation(Operation.extendFootprintTtl({ extendTo }))
    .setTimeout(300).build();
  const sim = await retry('simulate', () => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) return 'refused';
  console.log(tag(contract), 'fee (stroops):', sim.minResourceFee);
  if (!args.send) return 'dry';
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(payer);
  const hash = prepared.hash().toString('hex');
  console.log(tag(contract), 'tx hash', hash);
  let sent = null;
  for (let i = 1; i <= 5 && !sent; i++) { try { sent = await server.sendTransaction(prepared); } catch (e) { console.log('send try', i, 'failed', short(e)); await wait(4000); } }
  if (!sent || sent.status === 'ERROR') return 'refused';
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(H + '/transactions/' + hash, { signal: AbortSignal.timeout(15000) });
      if (r.status === 200) return (await r.json()).successful ? 'ok' : 'failed';
    } catch { /* again */ }
    await wait(3000);
  }
  return 'unseen';
}

const results = [];
for (const c of args.contracts) {
  let r;
  try { r = await one(c); } catch (e) { r = 'unreachable'; console.log(tag(c), String(e.message).slice(0, 100)); }
  results.push([c, r]);
  console.log('RESULT', tag(c), r);
}
const good = args.send ? 'ok' : 'dry';
const bad = results.filter(([, r]) => r !== good);
console.log(`done: ${results.length - bad.length} of ${results.length} ${args.send ? 'extended' : 'simulated fine'}`);
for (const [c, r] of bad) console.log(r === 'archived' ? `${c}: archived, restore it first` : `${c}: ${r}`);
process.exit(bad.length === 0 ? 0 : 1);
