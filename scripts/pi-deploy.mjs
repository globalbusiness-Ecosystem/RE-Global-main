// Deploys the deal contract on Pi TESTNET only, from your own computer, with any number of arbiters (1 to 9) and a threshold.
//   DEPLOYER_SECRET=S... node scripts/pi-deploy.mjs --wasm <file> --arbiters '["G...","G..."]' --threshold 2 [--dry-run]
//   DEPLOYER_SECRET=S... node scripts/pi-deploy.mjs --wasm-hash <64 hex> --arbiters '[...]' --threshold 2      (skips the upload)
// Pi's RPC drops requests, so every call is retried, the transaction status comes from Horizon, the same signed transaction is
// re-sent if an answer is lost (the network accepts it once), and the contract address is computed locally. Prints CONTRACT_ID=...
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Account, Address, Keypair, Operation, StrKey, TransactionBuilder, rpc } from '@stellar/stellar-sdk';
import { PASSPHRASE, constructorArgs, contractIdFor, newSalt, parseConfig } from './deploy-lib.mjs';

const RPC = 'https://rpc.testnet.minepi.com';
const H = 'https://api.testnet.minepi.com';
const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1] ?? null; };
const fail = (m) => { console.error('STOPPED: ' + m); process.exit(1); };
const wait = (ms) => new Promise((x) => setTimeout(x, ms));
const short = (e) => `code=${e.code || '-'} status=${e.response?.status ?? '-'} msg=${String(e.message).slice(0, 100)}`;

const secret = (process.env.DEPLOYER_SECRET || '').trim();
if (!StrKey.isValidEd25519SecretSeed(secret)) fail('DEPLOYER_SECRET is missing or is not a secret key');
let cfg;
try { cfg = parseConfig(flag('--arbiters'), flag('--threshold')); } catch (e) { fail(e.message); }
let wasm = null; let wasmHash = flag('--wasm-hash');
if (wasmHash) { if (!/^[0-9a-f]{64}$/.test(wasmHash)) fail('the wasm hash is 64 hex characters'); }
else {
  if (!flag('--wasm')) fail('give --wasm <file> or --wasm-hash <hash>');
  try { wasm = readFileSync(flag('--wasm')); } catch { fail('cannot read the wasm file: build it first'); }
  wasmHash = createHash('sha256').update(wasm).digest('hex');
}
const kp = Keypair.fromSecret(secret);
const salt = newSalt();
const contractId = contractIdFor(kp.publicKey(), salt, PASSPHRASE);
const FEE = process.env.INCLUSION_FEE || '200000';
const mk = (acct, op) => new TransactionBuilder(acct, { fee: FEE, networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(300).build();
const upOp = () => Operation.uploadContractWasm({ wasm });
const depOp = () => Operation.createCustomContract({ address: new Address(kp.publicKey()), wasmHash: Buffer.from(wasmHash, 'hex'), constructorArgs: constructorArgs(cfg), salt });

console.log(`network: pi-testnet\ndeployer: ${kp.publicKey()}\narbiters: ${cfg.arbiters.length}\nthreshold: ${cfg.threshold}\nwasm hash: ${wasmHash}\nexpected contract: ${contractId}`);
if (argv.includes('--dry-run')) { const a = new Account(kp.publicKey(), '1'); if (wasm) mk(a, upOp()); mk(a, depOp()); console.log('dry run: the transactions build, nothing was sent'); process.exit(0); }

const retry = async (label, f, n = 5) => {
  for (let i = 1; ; i++) {
    try { const r = await f(); console.log(label, 'ok'); return r; }
    catch (e) { console.log(label, 'try', i, 'failed', short(e)); if (i >= n) fail(label + ' failed ' + n + ' times'); await wait(4000); }
  }
};
const server = new rpc.Server(RPC, { timeout: 90000 });
async function submit(label, op) {
  const acct = await retry(label + ' account', () => server.getAccount(kp.publicKey()));
  const tx = mk(acct, op);
  const sim = await retry(label + ' simulate', () => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) fail(label + ' refused by the simulation: ' + sim.error);
  const p = rpc.assembleTransaction(tx, sim).build();
  p.sign(kp);
  const h = p.hash().toString('hex');
  console.log(label, 'tx hash', h);
  let sent = null;
  for (let i = 1; i <= 5 && !sent; i++) { try { sent = await server.sendTransaction(p); console.log(label, 'send', sent.status); } catch (e) { console.log(label, 'send try', i, 'failed', short(e)); await wait(4000); } }
  if (sent && sent.status === 'ERROR') fail(label + ': the network refused the transaction');
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(H + '/transactions/' + h, { signal: AbortSignal.timeout(15000) });
      if (r.status === 200) { const j = await r.json(); if (j.successful) return h; fail(label + ' failed on the chain: ' + h); }
    } catch { /* again */ }
    await wait(3000);
  }
  fail(label + ' not seen after 3 minutes: check ' + h);
}
if (wasm) await submit('upload', upOp());
await submit('deploy', depOp());
console.log('CONTRACT_ID=' + contractId);
