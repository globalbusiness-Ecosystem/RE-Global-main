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

/** The commands the owner runs on their own machine. The key lives in the owner's stellar-cli keystore, under `alias`. */
export function deployCommands(cfg: EscrowConfig, alias: string, network: NetworkId = 'pi-testnet'): string[] {
  const net = NETWORKS[network];
  const arbiters = JSON.stringify(cfg.arbiters);
  return [
    `stellar network add ${network} --rpc-url ${net.rpc} --network-passphrase "${net.passphrase}"`,
    `(cd contracts && cargo test)`,
    `stellar contract build --manifest-path contracts/deal/Cargo.toml`,
    `stellar contract deploy --wasm ${WASM_PATH} --source ${alias} --network ${network} -- --arbiters '${arbiters}' --threshold ${cfg.threshold}`,
  ];
}

const AMOUNT = /^[1-9][0-9]{0,29}$/;
/** Commands that list a payment token on a deployed deal contract. Listing waits 48 hours (apply_token), by design. The arbiters sign queue_token. */
export function tokenCommands(cfg: EscrowConfig, contractId: string, token: string, perDeal: string, total: string, alias: string, network: NetworkId = 'pi-testnet'): string[] | null {
  if (!isContractId(contractId) || !isContractId(token) || !validAlias(alias)) return null;
  if (!AMOUNT.test(perDeal) || !AMOUNT.test(total) || BigInt(total) < BigInt(perDeal)) return null;
  const signers = JSON.stringify(cfg.arbiters.slice(0, cfg.threshold));
  const base = `stellar contract invoke --id ${contractId} --source ${alias} --network ${network} --`;
  return [
    `${base} queue_token --token ${token} --per_deal ${perDeal} --total ${total} --signers '${signers}'`,
    `# wait 48 hours, then anyone can run:`,
    `${base} apply_token --token ${token}`,
  ];
}
