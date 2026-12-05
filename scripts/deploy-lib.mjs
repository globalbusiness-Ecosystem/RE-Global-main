// Pure helpers of scripts/pi-deploy.mjs, kept apart so tests/pi-deploy.test.ts can check them without a network.
// The rules are the deal contract's own: 1 to 9 distinct arbiters, and a threshold from 1 up to the number of arbiters.
import { Address, Keypair, StrKey, hash, nativeToScVal, xdr } from '@stellar/stellar-sdk';

export const PASSPHRASE = 'Pi Testnet';
export const MAX_ARBITERS = 9;

/** Parses and checks the arbiters (a JSON list of G... addresses) and the threshold. Throws a plain message. */
export function parseConfig(arbitersJson, thresholdText) {
  let list;
  try { list = JSON.parse(arbitersJson); } catch { throw new Error('the arbiters are not valid JSON'); }
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_ARBITERS) throw new Error(`the number of arbiters is 1 to ${MAX_ARBITERS}`);
  for (const a of list) if (typeof a !== 'string' || !StrKey.isValidEd25519PublicKey(a)) throw new Error('an arbiter address is not valid');
  if (new Set(list).size !== list.length) throw new Error('an arbiter is listed twice');
  if (!/^[1-9]$/.test(String(thresholdText ?? ''))) throw new Error('the threshold is a whole number from 1 to 9');
  const threshold = Number(thresholdText);
  if (threshold > list.length) throw new Error('the threshold is more than the number of arbiters');
  return { arbiters: list, threshold };
}

/** The constructor arguments of the deal contract: (arbiters: Vec<Address>, threshold: u32). */
export function constructorArgs(cfg) {
  return [xdr.ScVal.scvVec(cfg.arbiters.map((a) => new Address(a).toScVal())), nativeToScVal(cfg.threshold, { type: 'u32' })];
}

/** The contract address is fixed by the deployer address, the salt and the network, so it is known before anything is sent. */
export function contractIdFor(deployer, salt, passphrase = PASSPHRASE) {
  return StrKey.encodeContract(hash(xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
    networkId: hash(Buffer.from(passphrase)),
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt })),
  })).toXDR()));
}

export const newSalt = () => Keypair.random().rawPublicKey();
