#![no_std]
//! RE Global shares and income: one contract per property. It keeps who owns how many shares and pays the income
//! (rent, profit) to the holders in proportion, in any of the income tokens chosen at creation.
//! Global and flexible: every property fixes its own country tag, income tokens, fee, transfer rule, holder cap and trading date.
//! Design: docs/CONTRACT-SHARES.md. Immutable: there is no upgrade, mint or burn function.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env, String, Vec,
};

/// Highest service fee any property may carry: 5%. A code constant, nobody can raise it.
pub const MAX_FEE_BPS: u32 = 500;
/// A change of the arbiters waits this long before it can be applied: 48 hours.
pub const TIMELOCK_SECS: u64 = 48 * 60 * 60;
pub const MAX_ARBITERS: u32 = 9;
pub const MAX_INCOME_TOKENS: u32 = 5;
pub const MAX_DECIMALS: u32 = 7;
pub const MAX_BATCH: u32 = 50;
/// Largest supply a property may have. Income is split with a resolution of 1/SCALE; with a bigger supply a small deposit could
/// stay waiting as rounding dust for a long time. At this limit the dust is always below 1,000,000 units (0.1 Pi).
pub const MAX_SUPPLY: i128 = 1_000_000_000_000_000_000;
/// Income per share is kept scaled by this, so small deposits still split exactly.
pub const SCALE: i128 = 1_000_000_000_000;

const DAY: u32 = 17_280; // ledgers per day (5 s)
const TTL_MIN: u32 = 30 * DAY;
const TTL_MAX: u32 = 365 * DAY;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 1,
    BadConfig = 2,
    Paused = 3,
    NoBalance = 4,
    NotAllowed = 5,
    OverCap = 6,
    TooEarly = 7,
    UnknownToken = 8,
    BadSigners = 9,
    NothingQueued = 10,
    Overflow = 11,
    SamePerson = 12,
}

/// Who may receive shares.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Mode {
    /// Any address.
    Open,
    /// Only addresses the arbiters have allowed (for example after identity checks).
    Allowlist,
}

/// Everything a property fixes at creation.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Params {
    pub name: String,
    pub symbol: String,
    /// A country code such as "EG", or "GLOBAL". Information only: it lets the platform and wallets show where the property is.
    pub country: String,
    pub decimals: u32,
    pub total_supply: i128,
    pub issuer: Address,
    pub income_tokens: Vec<Address>,
    pub fee_bps: u32,
    pub fee_to: Address,
    pub mode: Mode,
    /// Largest share of the supply one holder (other than the issuer) may hold, in basis points. 0 means no limit.
    pub max_holder_bps: u32,
    /// Until this time only the issuer may transfer (the primary sale). 0 means trading is open from the start.
    pub trading_opens_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pending {
    pub arbiters: Vec<Address>,
    pub threshold: u32,
    pub eta: u64,
}

#[contracttype]
enum Key {
    Params,
    Arbiters,
    Threshold,
    Paused,
    Queued,
    Bal(Address),
    Allowed(Address),
    Acc(Address),
    Dust(Address),
    Paid(Address, Address),
    Owed(Address, Address),
}

#[contract]
pub struct Shares;

fn valid_set(arbiters: &Vec<Address>, threshold: u32) -> bool {
    let n = arbiters.len();
    if n == 0 || n > MAX_ARBITERS || threshold == 0 || threshold > n {
        return false;
    }
    for i in 0..n {
        for j in (i + 1)..n {
            if arbiters.get(i).unwrap() == arbiters.get(j).unwrap() {
                return false;
            }
        }
    }
    true
}

fn has_duplicates(v: &Vec<Address>) -> bool {
    for i in 0..v.len() {
        for j in (i + 1)..v.len() {
            if v.get(i).unwrap() == v.get(j).unwrap() {
                return true;
            }
        }
    }
    false
}

fn params(env: &Env) -> Params {
    env.storage().instance().get(&Key::Params).unwrap()
}

fn is_paused(env: &Env) -> bool {
    env.storage().instance().get(&Key::Paused).unwrap_or(false)
}

/// `signers` must be distinct members of the arbiter set, at least `threshold` of them, and each must authorize this call.
fn check_signers(env: &Env, signers: &Vec<Address>) -> Result<(), Error> {
    let arbiters: Vec<Address> = env.storage().instance().get(&Key::Arbiters).ok_or(Error::BadConfig)?;
    let threshold: u32 = env.storage().instance().get(&Key::Threshold).ok_or(Error::BadConfig)?;
    if signers.len() < threshold {
        return Err(Error::BadSigners);
    }
    for i in 0..signers.len() {
        let s = signers.get(i).unwrap();
        if !arbiters.contains(&s) {
            return Err(Error::BadSigners);
        }
        for j in (i + 1)..signers.len() {
            if signers.get(j).unwrap() == s {
                return Err(Error::BadSigners);
            }
        }
    }
    for i in 0..signers.len() {
        signers.get(i).unwrap().require_auth();
    }
    Ok(())
}

fn bump(env: &Env, k: &Key) {
    env.storage().persistent().extend_ttl(k, TTL_MIN, TTL_MAX);
}

fn get_i128(env: &Env, k: &Key) -> i128 {
    let v: i128 = env.storage().persistent().get(k).unwrap_or(0);
    if env.storage().persistent().has(k) {
        bump(env, k);
    }
    v
}

fn set_i128(env: &Env, k: &Key, v: i128) {
    env.storage().persistent().set(k, &v);
    bump(env, k);
}

fn balance_of(env: &Env, who: &Address) -> i128 {
    get_i128(env, &Key::Bal(who.clone()))
}

/// Brings the holder up to date with the income of every token, using their balance as it is now.
/// Must run before any change of that holder's balance.
fn settle(env: &Env, who: &Address, p: &Params) -> Result<(), Error> {
    let bal = balance_of(env, who);
    for i in 0..p.income_tokens.len() {
        let t = p.income_tokens.get(i).unwrap();
        let acc = get_i128(env, &Key::Acc(t.clone()));
        let paid_k = Key::Paid(who.clone(), t.clone());
        let paid = get_i128(env, &paid_k);
        if acc > paid && bal > 0 {
            let add = bal.checked_mul(acc - paid).ok_or(Error::Overflow)? / SCALE;
            if add > 0 {
                let owed_k = Key::Owed(who.clone(), t.clone());
                let owed = get_i128(env, &owed_k);
                set_i128(env, &owed_k, owed.checked_add(add).ok_or(Error::Overflow)?);
            }
        }
        if acc != paid {
            set_i128(env, &paid_k, acc);
        }
    }
    Ok(())
}

/// What the holder could take now for one token, without changing anything.
fn pending(env: &Env, who: &Address, t: &Address) -> Result<i128, Error> {
    let bal = balance_of(env, who);
    let acc = get_i128(env, &Key::Acc(t.clone()));
    let paid = get_i128(env, &Key::Paid(who.clone(), t.clone()));
    let owed = get_i128(env, &Key::Owed(who.clone(), t.clone()));
    let extra = if acc > paid && bal > 0 { bal.checked_mul(acc - paid).ok_or(Error::Overflow)? / SCALE } else { 0 };
    owed.checked_add(extra).ok_or(Error::Overflow)
}

/// fee = amount * fee_bps / 10000, rounded down.
pub fn fee_of(amount: i128, fee_bps: u32) -> Result<i128, Error> {
    amount.checked_mul(fee_bps as i128).map(|x| x / 10_000).ok_or(Error::Overflow)
}

#[allow(deprecated)]
fn emit(env: &Env, name: soroban_sdk::Symbol, who: &Address, amount: i128) {
    env.events().publish((symbol_short!("shares"), name, who.clone()), amount);
}

#[contractimpl]
impl Shares {
    /// Runs once, when the contract is deployed. Fixes every setting of the property and gives the whole supply to the issuer.
    pub fn __constructor(env: Env, p: Params, arbiters: Vec<Address>, threshold: u32) -> Result<(), Error> {
        if !valid_set(&arbiters, threshold) {
            return Err(Error::BadConfig);
        }
        let tokens = p.income_tokens.len();
        if p.total_supply <= 0
            || p.total_supply > MAX_SUPPLY
            || p.decimals > MAX_DECIMALS
            || p.fee_bps > MAX_FEE_BPS
            || p.max_holder_bps > 10_000
            || tokens == 0
            || tokens > MAX_INCOME_TOKENS
            || has_duplicates(&p.income_tokens)
            || p.name.is_empty()
            || p.symbol.is_empty()
        {
            return Err(Error::BadConfig);
        }
        // deposits are scaled by SCALE and divided by the supply: keep that exact for the largest supply
        if p.total_supply.checked_mul(SCALE).is_none() {
            return Err(Error::BadConfig);
        }
        env.storage().instance().set(&Key::Params, &p);
        env.storage().instance().set(&Key::Arbiters, &arbiters);
        env.storage().instance().set(&Key::Threshold, &threshold);
        set_i128(&env, &Key::Bal(p.issuer.clone()), p.total_supply);
        Ok(())
    }

    // ---- the share token (a SEP-41 style subset, enough for balances and transfers in wallets) ----

    pub fn name(env: Env) -> String { params(&env).name }
    pub fn symbol(env: Env) -> String { params(&env).symbol }
    pub fn decimals(env: Env) -> u32 { params(&env).decimals }
    pub fn total_supply(env: Env) -> i128 { params(&env).total_supply }
    pub fn balance(env: Env, who: Address) -> i128 { balance_of(&env, &who) }
    pub fn params(env: Env) -> Params { params(&env) }

    /// Moves shares. The sender signs. The rules of this property apply: trading date, who may receive, holder cap, pause.
    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) -> Result<(), Error> {
        from.require_auth();
        let p = params(&env);
        if is_paused(&env) {
            return Err(Error::Paused);
        }
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if from == to {
            return Err(Error::SamePerson);
        }
        if from != p.issuer && env.ledger().timestamp() < p.trading_opens_at {
            return Err(Error::TooEarly);
        }
        let from_bal = balance_of(&env, &from);
        if from_bal < amount {
            return Err(Error::NoBalance);
        }
        if to != p.issuer {
            if p.mode == Mode::Allowlist && !env.storage().persistent().get::<_, bool>(&Key::Allowed(to.clone())).unwrap_or(false) {
                return Err(Error::NotAllowed);
            }
            if p.max_holder_bps > 0 {
                let after = balance_of(&env, &to).checked_add(amount).ok_or(Error::Overflow)?;
                let limit = p.total_supply.checked_mul(p.max_holder_bps as i128).ok_or(Error::Overflow)? / 10_000;
                if after > limit {
                    return Err(Error::OverCap);
                }
            }
        }
        settle(&env, &from, &p)?;
        settle(&env, &to, &p)?;
        set_i128(&env, &Key::Bal(from.clone()), from_bal - amount);
        let to_bal = balance_of(&env, &to);
        set_i128(&env, &Key::Bal(to.clone()), to_bal.checked_add(amount).ok_or(Error::Overflow)?);
        emit(&env, symbol_short!("transfer"), &from, amount);
        Ok(())
    }

    // ---- income ----

    /// Anyone may add income in one of the income tokens. The fee fixed at creation goes to the fee address,
    /// the rest is shared by all shares. A leftover smaller than one share unit is kept and added to the next deposit.
    pub fn deposit_income(env: Env, from: Address, token: Address, amount: i128) -> Result<(), Error> {
        from.require_auth();
        let p = params(&env);
        if is_paused(&env) {
            return Err(Error::Paused);
        }
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if !p.income_tokens.contains(&token) {
            return Err(Error::UnknownToken);
        }
        let fee = fee_of(amount, p.fee_bps)?;
        // The pool is kept in scaled units. What does not divide evenly by the supply (always less than the supply) is the dust:
        // it is carried to the next deposit, and it is never counted twice, so the contract can never owe more than it holds.
        let pool = (amount - fee)
            .checked_mul(SCALE)
            .and_then(|x| x.checked_add(get_i128(&env, &Key::Dust(token.clone()))))
            .ok_or(Error::Overflow)?;
        let per_share = pool / p.total_supply;
        let dust = pool - per_share * p.total_supply;
        let acc = get_i128(&env, &Key::Acc(token.clone())).checked_add(per_share).ok_or(Error::Overflow)?;
        let t = token::Client::new(&env, &token);
        let me = env.current_contract_address();
        t.transfer(&from, &me, &amount);
        if fee > 0 {
            t.transfer(&me, &p.fee_to, &fee);
        }
        set_i128(&env, &Key::Acc(token.clone()), acc);
        set_i128(&env, &Key::Dust(token), dust);
        emit(&env, symbol_short!("income"), &from, amount);
        Ok(())
    }

    /// What the holder can take now in one token.
    pub fn claimable(env: Env, who: Address, token: Address) -> Result<i128, Error> {
        if !params(&env).income_tokens.contains(&token) {
            return Err(Error::UnknownToken);
        }
        pending(&env, &who, &token)
    }

    /// The holder takes what they are owed in one token. Always works: not stopped by the pause or by the allowlist.
    pub fn claim(env: Env, who: Address, token: Address) -> Result<i128, Error> {
        who.require_auth();
        let p = params(&env);
        if !p.income_tokens.contains(&token) {
            return Err(Error::UnknownToken);
        }
        settle(&env, &who, &p)?;
        let k = Key::Owed(who.clone(), token.clone());
        let owed = get_i128(&env, &k);
        if owed > 0 {
            set_i128(&env, &k, 0);
            token::Client::new(&env, &token).transfer(&env.current_contract_address(), &who, &owed);
            emit(&env, symbol_short!("claimed"), &who, owed);
        }
        Ok(owed)
    }

    // ---- control by the arbiter threshold: never money, never shares ----

    pub fn allow(env: Env, addresses: Vec<Address>, signers: Vec<Address>) -> Result<(), Error> {
        if addresses.len() > MAX_BATCH {
            return Err(Error::BadConfig);
        }
        check_signers(&env, &signers)?;
        for i in 0..addresses.len() {
            let k = Key::Allowed(addresses.get(i).unwrap());
            env.storage().persistent().set(&k, &true);
            bump(&env, &k);
        }
        Ok(())
    }

    /// Stops an address from receiving more shares. Its shares and its income stay untouched.
    pub fn disallow(env: Env, addresses: Vec<Address>, signers: Vec<Address>) -> Result<(), Error> {
        if addresses.len() > MAX_BATCH {
            return Err(Error::BadConfig);
        }
        check_signers(&env, &signers)?;
        for i in 0..addresses.len() {
            env.storage().persistent().remove(&Key::Allowed(addresses.get(i).unwrap()));
        }
        Ok(())
    }

    pub fn is_allowed(env: Env, who: Address) -> bool {
        env.storage().persistent().get(&Key::Allowed(who)).unwrap_or(false)
    }

    /// Stops transfers and new income only. Claiming always works.
    pub fn set_paused(env: Env, paused: bool, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        env.storage().instance().set(&Key::Paused, &paused);
        Ok(())
    }

    pub fn queue_arbiters(env: Env, arbiters: Vec<Address>, threshold: u32, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        if !valid_set(&arbiters, threshold) {
            return Err(Error::BadConfig);
        }
        let eta = env.ledger().timestamp() + TIMELOCK_SECS;
        env.storage().instance().set(&Key::Queued, &Pending { arbiters, threshold, eta });
        Ok(())
    }

    pub fn cancel_arbiters(env: Env, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        env.storage().instance().remove(&Key::Queued);
        Ok(())
    }

    /// Anyone may apply a queued change once the timelock has passed.
    pub fn apply_arbiters(env: Env) -> Result<(), Error> {
        let p: Pending = env.storage().instance().get(&Key::Queued).ok_or(Error::NothingQueued)?;
        if env.ledger().timestamp() < p.eta {
            return Err(Error::TooEarly);
        }
        env.storage().instance().set(&Key::Arbiters, &p.arbiters);
        env.storage().instance().set(&Key::Threshold, &p.threshold);
        env.storage().instance().remove(&Key::Queued);
        Ok(())
    }

    pub fn arbiters(env: Env) -> Vec<Address> {
        env.storage().instance().get(&Key::Arbiters).unwrap()
    }
    pub fn threshold(env: Env) -> u32 {
        env.storage().instance().get(&Key::Threshold).unwrap()
    }
    pub fn paused(env: Env) -> bool {
        is_paused(&env)
    }
    pub fn queued(env: Env) -> Option<Pending> {
        env.storage().instance().get(&Key::Queued)
    }
}

#[cfg(test)]
mod test;
