import { isAccountId, isContractId, validAlias, NETWORKS, MAX_ARBITERS, type EscrowConfig, type NetworkId } from '@/lib/escrow-config';

// Settings of one property's shares contract (contracts/shares) and the deploy commands built from them.
// Pure: no secrets, no network. The checks mirror the contract constructor, so a bad value is refused here before it reaches the chain.
// The contract fixes every setting at deploy and is immutable afterwards, so these are checked twice: here and by the constructor.

export const SHARES_WASM_PATH = 'contracts/target/wasm32v1-none/release/re_shares.wasm';
export const LIMITS = { maxFeeBps: 500, maxIncomeTokens: 5, maxDecimals: 7, maxSupply: BigInt('1000000000000000000'), scale: BigInt('1000000000000') } as const;

export interface SharesInput {
  name: string; symbol: string; country: string; decimals: string; totalSupply: string; issuer: string;
  incomeTokens: string[]; feeBps: string; feeTo: string; mode: string; maxHolderBps: string; tradingOpensAt: string;
}
export type SharesIssue =
  | 'name' | 'symbol' | 'country' | 'decimals' | 'supply' | 'supply_big' | 'issuer' | 'tokens_count' | 'token_invalid' | 'token_duplicate'
  | 'fee' | 'fee_to' | 'mode' | 'max_holder' | 'opens_at';
export type SharesCheck = { ok: true; params: Record<string, unknown> } | { ok: false; issues: { code: SharesIssue; index?: number }[] };

const UINT = /^(0|[1-9][0-9]{0,29})$/;
const uint = (s: string) => (UINT.test(s.trim()) ? BigInt(s.trim()) : null);
const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max && !/[\x00-\x1f\x7f'"\\]/.test(s);

export function validateShares(x: SharesInput): SharesCheck {
  const issues: { code: SharesIssue; index?: number }[] = [];
  if (!text(x.name, 64)) issues.push({ code: 'name' });
  if (!text(x.symbol, 12) || /\s/.test(x.symbol)) issues.push({ code: 'symbol' });
  if (!/^([A-Z]{2}|GLOBAL)$/.test(x.country.trim())) issues.push({ code: 'country' });
  const dec = uint(x.decimals);
  if (dec === null || dec > BigInt(LIMITS.maxDecimals)) issues.push({ code: 'decimals' });
  const supply = uint(x.totalSupply);
  if (supply === null || supply <= BigInt(0)) issues.push({ code: 'supply' });
  else if (supply > LIMITS.maxSupply || supply * LIMITS.scale > (BigInt(1) << BigInt(127)) - BigInt(1)) issues.push({ code: 'supply_big' });
  if (!isAccountId(x.issuer.trim())) issues.push({ code: 'issuer' });
  const tokens = x.incomeTokens.map((t) => t.trim());
  if (tokens.length < 1 || tokens.length > LIMITS.maxIncomeTokens) issues.push({ code: 'tokens_count' });
  tokens.forEach((t, i) => { if (!isContractId(t)) issues.push({ code: 'token_invalid', index: i + 1 }); });
  tokens.forEach((t, i) => { if (t && tokens.indexOf(t) !== i) issues.push({ code: 'token_duplicate', index: i + 1 }); });
  const fee = uint(x.feeBps);
  if (fee === null || fee > BigInt(LIMITS.maxFeeBps)) issues.push({ code: 'fee' });
  if (!isAccountId(x.feeTo.trim())) issues.push({ code: 'fee_to' });
  if (x.mode !== 'Open' && x.mode !== 'Allowlist') issues.push({ code: 'mode' });
  const mh = uint(x.maxHolderBps);
  if (mh === null || mh > BigInt(10000)) issues.push({ code: 'max_holder' });
  const opens = uint(x.tradingOpensAt);
  if (opens === null || opens > BigInt('18446744073709551615')) issues.push({ code: 'opens_at' });
  if (issues.length) return { ok: false, issues };
  return {
    ok: true,
    params: {
      name: x.name.trim(), symbol: x.symbol.trim(), country: x.country.trim(), decimals: Number(dec), total_supply: String(supply), issuer: x.issuer.trim(),
      income_tokens: tokens, fee_bps: Number(fee), fee_to: x.feeTo.trim(), mode: x.mode, max_holder_bps: Number(mh), trading_opens_at: String(opens),
    },
  };
}

/** The commands the owner runs on their own machine. Same arbiters and threshold as the saved escrow settings. The key stays in the owner's stellar-cli keystore. */
export function sharesDeployCommands(params: Record<string, unknown>, cfg: EscrowConfig, alias: string, network: NetworkId = 'pi-testnet'): string[] | null {
  if (!validAlias(alias) || cfg.arbiters.length < 1 || cfg.arbiters.length > MAX_ARBITERS) return null;
  const net = NETWORKS[network];
  return [
    `stellar network add ${network} --rpc-url ${net.rpc} --network-passphrase "${net.passphrase}"`,
    `(cd contracts && cargo test)`,
    `stellar contract build --manifest-path contracts/shares/Cargo.toml`,
    `stellar contract deploy --wasm ${SHARES_WASM_PATH} --source ${alias} --network ${network} -- --p '${JSON.stringify(params)}' --arbiters '${JSON.stringify(cfg.arbiters)}' --threshold ${cfg.threshold}`,
  ];
}
