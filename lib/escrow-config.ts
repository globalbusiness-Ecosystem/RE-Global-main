// Settings of the on-chain escrow contract (contracts/escrow, design in docs/CONTRACT-ESCROW.md) and the deploy commands built from them.
// Pure: no secrets, no network. The deploy itself is run by the owner on their own machine with their own key; the server never holds it.

export const MAX_ARBITERS = 9;
/** Only the Pi test network is offered. Mainnet stays closed until counsel has answered, the audit is done and the mode is raised. */
export const NETWORKS = {
  'pi-testnet': { rpc: 'https://rpc.testnet.minepi.com', passphrase: 'Pi Testnet' },
} as const;
export type NetworkId = keyof typeof NETWORKS;
export const WASM_PATH = 'contracts/target/wasm32v1-none/release/re_deal.wasm';

// ---- Stellar address checks (version byte, base32, CRC16-XModem); no dependency so the admin panel stays light ----

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function crc16(bytes: number[]): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function strkey(s: unknown, versionByte: number): boolean {
  if (typeof s !== 'string' || s.length !== 56 || s[0] !== (versionByte === 6 << 3 ? 'G' : 'C')) return false;
  let bits = 0;
  let acc = 0;
  const out: number[] = [];
  for (const ch of s) {
    const v = B32.indexOf(ch);
    if (v < 0) return false;
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  if (out.length !== 35 || bits !== 0 || out[0] !== versionByte) return false;
  const want = out[33] | (out[34] << 8);
  return crc16(out.slice(0, 33)) === want;
}

export const isAccountId = (s: unknown): boolean => strkey(s, 6 << 3);
export const isContractId = (s: unknown): boolean => strkey(s, 2 << 3);

// ---- the settings ----

export interface EscrowConfig { arbiters: string[]; threshold: number }
export type ConfigIssue = 'arbiters_count' | 'arbiter_invalid' | 'arbiter_duplicate' | 'threshold_range';
export type ConfigWarning = 'few_arbiters' | 'weak_threshold';

export type ConfigCheck =
  | { ok: true; value: EscrowConfig; warnings: ConfigWarning[] }
  | { ok: false; issues: { code: ConfigIssue; index?: number }[] };

export function validateEscrowConfig(arbiters: unknown, threshold: unknown): ConfigCheck {
  const issues: { code: ConfigIssue; index?: number }[] = [];
  const list = Array.isArray(arbiters) ? arbiters.map((a) => (typeof a === 'string' ? a.trim() : '')) : [];
  if (list.length < 1 || list.length > MAX_ARBITERS) issues.push({ code: 'arbiters_count' });
  list.forEach((a, i) => { if (!isAccountId(a)) issues.push({ code: 'arbiter_invalid', index: i + 1 }); });
  list.forEach((a, i) => { if (a && list.indexOf(a) !== i) issues.push({ code: 'arbiter_duplicate', index: i + 1 }); });
  const th = typeof threshold === 'number' ? threshold : Number(threshold);
  if (!Number.isInteger(th) || th < 1 || th > list.length) issues.push({ code: 'threshold_range' });
  if (issues.length > 0) return { ok: false, issues };
  const warnings: ConfigWarning[] = [];
  if (list.length < 3) warnings.push('few_arbiters');
  if (th < 2 || th * 2 <= list.length) warnings.push('weak_threshold');
  return { ok: true, value: { arbiters: list, threshold: th }, warnings };
}

export const validAlias = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(s);

/** The commands the owner runs on their own machine. The key lives in the owner's stellar-cli keystore, under `alias`.
 *  The deploy goes through scripts/pi-deploy.mjs (any number of arbiters, retries, the contract address computed locally) because the plain CLI deploy times out on Pi. */
export function deployCommands(cfg: EscrowConfig, alias: string, network: NetworkId = 'pi-testnet'): string[] {
  const arbiters = JSON.stringify(cfg.arbiters);
  void network;
  return [
    `(cd contracts && cargo test)`,
    `stellar contract build --manifest-path contracts/deal/Cargo.toml`,
    `DEPLOYER_SECRET=$(stellar keys secret ${alias}) node scripts/pi-deploy.mjs --wasm ${WASM_PATH} --arbiters '${arbiters}' --threshold ${cfg.threshold}`,
  ];
}

const AMOUNT = /^[1-9][0-9]{0,29}$/;

/** How the arbiters sign a call. "single": every key is on the owner's machine (rehearsals, tests). "distributed": each arbiter signs on his own device
 *  and only a request file and signature files travel (scripts/arbiter-sign.mjs); nobody ever holds another arbiter's key. */
export type SigningMode = 'single' | 'distributed';
export const SIGNING_MODES: readonly SigningMode[] = ['single', 'distributed'];
export const parseSigningMode = (x: unknown): SigningMode => (x === 'distributed' ? 'distributed' : 'single');

/** Commands for a call that needs `threshold` arbiters, in the chosen mode. `aliases` are stellar-cli names (single mode) and are the arbiters' own key names (distributed mode). */
export function signedCallCommands(cfg: EscrowConfig, contractId: string, fn: string, argsJson: string, alias: string, mode: SigningMode, aliases?: string[]): string[] | null {
  if (!isContractId(contractId) || !validAlias(alias) || !/^[a-z_][a-z0-9_]{0,31}$/.test(fn)) return null;
  const names = Array.from({ length: cfg.threshold }, (_, i) => aliases?.[i] ?? `arb${i + 1}`);
  if (!names.every(validAlias)) return null;
  const q = `'${argsJson}'`;
  if (mode === 'distributed') {
    const signers = cfg.arbiters.slice(0, cfg.threshold).join(',');
    return [
      `# 1) the coordinator prepares the request. It holds no secret: send request.json to each signer`,
      `node scripts/arbiter-sign.mjs prepare ${contractId} ${fn} ${q} --signers ${signers} --source $(stellar keys address ${alias}) --out request.json`,
      `# 2) each signer, on HIS OWN device, reads what he approves and signs with his own key (his key never leaves his device):`,
      `node scripts/arbiter-sign.mjs show request.json`,
      ...names.map((n, i) => `ARB=$(stellar keys secret ${n}) node scripts/arbiter-sign.mjs sign request.json --key ARB --out sig-${i + 1}.json --yes   # signer ${i + 1}`),
      `# 3) the coordinator puts the returned sig-*.json files next to request.json, checks, and sends`,
      `node scripts/arbiter-sign.mjs check request.json sig-*.json`,
      `export SRC=$(stellar keys secret ${alias})`,
      `node scripts/arbiter-sign.mjs submit request.json sig-*.json --source SRC`,
    ];
  }
  const vars = names.map((_, i) => `ARB${i + 1}`);
  return [
    `# each arbiter key is read into its own variable; nothing secret is printed`,
    ...names.map((n, i) => `export ${vars[i]}=$(stellar keys secret ${n})`),
    `export SRC=$(stellar keys secret ${alias})`,
    `node scripts/arbiter-invoke.mjs ${contractId} ${fn} ${q} --signers ${vars.join(',')} --source SRC`,
  ];
}

/** Commands that list a payment token on a deployed deal contract. Listing waits 48 hours (apply_token), by design.
 *  queue_token is signed by `threshold` arbiters, either all from this machine ("single") or each on his own device ("distributed"). */
export function tokenCommands(cfg: EscrowConfig, contractId: string, token: string, perDeal: string, total: string, alias: string, network: NetworkId = 'pi-testnet', aliases?: string[], mode: SigningMode = 'single'): string[] | null {
  void network;
  if (!isContractId(contractId) || !isContractId(token) || !validAlias(alias)) return null;
  if (!AMOUNT.test(perDeal) || !AMOUNT.test(total) || BigInt(total) < BigInt(perDeal)) return null;
  const q = JSON.stringify([['address', token], ['i128', perDeal], ['i128', total], ['vec:address', '@signers']]);
  const a = `'${JSON.stringify([['address', token]])}'`;
  const head = signedCallCommands(cfg, contractId, 'queue_token', q, alias, mode, aliases);
  if (!head) return null;
  return [
    ...head,
    `# wait 48 hours, then anyone can run:`,
    `node scripts/arbiter-invoke.mjs ${contractId} apply_token ${a} --signers SRC --source SRC`,
  ];
}
