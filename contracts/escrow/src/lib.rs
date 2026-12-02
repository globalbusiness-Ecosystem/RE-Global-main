#![no_std]
//! RE Global escrow: one deal per sale. The buyer deposits the price, the seller is paid only when both agree,
//! or the money returns to the buyer. The platform never holds the money.
//! Design: docs/CONTRACT-ESCROW.md. Immutable: there is no upgrade function.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env, Vec,
};

/// Highest service fee any deal may carry: 5%. A code constant, nobody can raise it.
pub const MAX_FEE_BPS: u32 = 500;
/// Longest deadline a deal may have: 180 days.
pub const MAX_DEADLINE_SECS: u64 = 180 * 24 * 60 * 60;
/// A change of the arbiters waits this long before it can be applied: 48 hours.
pub const TIMELOCK_SECS: u64 = 48 * 60 * 60;
pub const MAX_ARBITERS: u32 = 9;

const DAY: u32 = 17_280; // ledgers per day (5 s)
const TTL_MIN: u32 = 30 * DAY;
const TTL_MAX: u32 = 365 * DAY;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 1,
    FeeTooHigh = 2,
    BadDeadline = 3,
    SamePerson = 4,
    Paused = 5,
    NotFound = 6,
    WrongState = 7,
    NotParty = 8,
    TooLate = 9,
    TooEarly = 10,
    NotAgreed = 11,
    BadSigners = 12,
    BadConfig = 13,
    NothingQueued = 14,
    Overflow = 15,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum State {
    Created,
    Funded,
    Disputed,
    Released,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deal {
    pub buyer: Address,
    pub seller: Address,
    pub token: Address,
    pub price: i128,
    pub deadline: u64,
    pub fee_bps: u32,
    pub fee_to: Address,
    pub state: State,
    pub buyer_ok: bool,
    pub seller_ok: bool,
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
    Arbiters,
    Threshold,
    Paused,
    Count,
    Queued,
    Deal(u64),
}

#[contract]
pub struct Escrow;

fn valid_set(env: &Env, arbiters: &Vec<Address>, threshold: u32) -> bool {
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
    let _ = env;
    true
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

fn load(env: &Env, id: u64) -> Result<Deal, Error> {
    let k = Key::Deal(id);
    let d: Deal = env.storage().persistent().get(&k).ok_or(Error::NotFound)?;
    env.storage().persistent().extend_ttl(&k, TTL_MIN, TTL_MAX);
    Ok(d)
}

fn save(env: &Env, id: u64, d: &Deal) {
    let k = Key::Deal(id);
    env.storage().persistent().set(&k, d);
    env.storage().persistent().extend_ttl(&k, TTL_MIN, TTL_MAX);
}

fn is_paused(env: &Env) -> bool {
    env.storage().instance().get(&Key::Paused).unwrap_or(false)
}

/// fee = price * fee_bps / 10000, rounded down. The seller receives the rest, so seller + fee == price always.
pub fn fee_of(price: i128, fee_bps: u32) -> Result<i128, Error> {
    price.checked_mul(fee_bps as i128).map(|x| x / 10_000).ok_or(Error::Overflow)
}

fn pay_out(env: &Env, d: &Deal, to_seller: bool) -> Result<(), Error> {
    let t = token::Client::new(env, &d.token);
    let me = env.current_contract_address();
    if to_seller {
        let fee = fee_of(d.price, d.fee_bps)?;
        let net = d.price - fee;
        if net > 0 {
            t.transfer(&me, &d.seller, &net);
        }
        if fee > 0 {
            t.transfer(&me, &d.fee_to, &fee);
        }
    } else {
        t.transfer(&me, &d.buyer, &d.price);
    }
    Ok(())
}

#[allow(deprecated)]
fn emit(env: &Env, name: soroban_sdk::Symbol, id: u64) {
    env.events().publish((symbol_short!("escrow"), name), id);
}

#[contractimpl]
impl Escrow {
    /// Runs once, when the contract is deployed. Sets the arbiters and the threshold.
    pub fn __constructor(env: Env, arbiters: Vec<Address>, threshold: u32) -> Result<(), Error> {
        if !valid_set(&env, &arbiters, threshold) {
            return Err(Error::BadConfig);
        }
        env.storage().instance().set(&Key::Arbiters, &arbiters);
        env.storage().instance().set(&Key::Threshold, &threshold);
        env.storage().instance().set(&Key::Count, &0u64);
        Ok(())
    }

    /// Fixes the terms of a deal. The fee is copied into the deal and can never change for it.
    #[allow(clippy::too_many_arguments)]
    pub fn create(
        env: Env, buyer: Address, seller: Address, token: Address, price: i128,
        deadline: u64, fee_bps: u32, fee_to: Address,
    ) -> Result<u64, Error> {
        buyer.require_auth();
        if is_paused(&env) {
            return Err(Error::Paused);
        }
        if price <= 0 {
            return Err(Error::BadAmount);
        }
        if fee_bps > MAX_FEE_BPS {
            return Err(Error::FeeTooHigh);
        }
        if buyer == seller {
            return Err(Error::SamePerson);
        }
        let now = env.ledger().timestamp();
        if deadline <= now || deadline - now > MAX_DEADLINE_SECS {
            return Err(Error::BadDeadline);
        }
        fee_of(price, fee_bps)?;
        let id: u64 = env.storage().instance().get(&Key::Count).unwrap_or(0) + 1;
        env.storage().instance().set(&Key::Count, &id);
        let d = Deal {
            buyer, seller, token, price, deadline, fee_bps, fee_to,
            state: State::Created, buyer_ok: false, seller_ok: false,
        };
        save(&env, id, &d);
        emit(&env, symbol_short!("created"), id);
        Ok(id)
    }

    /// The buyer deposits exactly the price.
    pub fn fund(env: Env, id: u64) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        d.buyer.require_auth();
        if is_paused(&env) {
            return Err(Error::Paused);
        }
        if d.state != State::Created {
            return Err(Error::WrongState);
        }
        if env.ledger().timestamp() >= d.deadline {
            return Err(Error::TooLate);
        }
        token::Client::new(&env, &d.token).transfer(&d.buyer, &env.current_contract_address(), &d.price);
        d.state = State::Funded;
        save(&env, id, &d);
        emit(&env, symbol_short!("funded"), id);
        Ok(())
    }

    /// The buyer or the seller agrees to release the money to the seller. Only before the deadline, and not during a dispute.
    pub fn approve_release(env: Env, id: u64, who: Address) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        who.require_auth();
        if d.state != State::Funded {
            return Err(Error::WrongState);
        }
        if env.ledger().timestamp() >= d.deadline {
            return Err(Error::TooLate);
        }
        if who == d.buyer {
            d.buyer_ok = true;
        } else if who == d.seller {
            d.seller_ok = true;
        } else {
            return Err(Error::NotParty);
        }
        save(&env, id, &d);
        emit(&env, symbol_short!("approved"), id);
        Ok(())
    }

    /// Anyone may call this once both agreed: the money goes only to the seller and the fee address fixed in the deal.
    pub fn release(env: Env, id: u64) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        if d.state != State::Funded {
            return Err(Error::WrongState);
        }
        if !(d.buyer_ok && d.seller_ok) {
            return Err(Error::NotAgreed);
        }
        d.state = State::Released;
        save(&env, id, &d);
        pay_out(&env, &d, true)?;
        emit(&env, symbol_short!("released"), id);
        Ok(())
    }

    /// The seller may return the money to the buyer at any time. The buyer may take it back after the deadline,
    /// unless both already agreed to release (then the release can still be called).
    pub fn refund(env: Env, id: u64, who: Address) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        who.require_auth();
        if d.state != State::Funded && d.state != State::Disputed {
            return Err(Error::WrongState);
        }
        if who == d.seller {
            // giving the money back is always safe for the buyer
        } else if who == d.buyer {
            if d.state != State::Funded {
                return Err(Error::WrongState);
            }
            if env.ledger().timestamp() < d.deadline {
                return Err(Error::TooEarly);
            }
            if d.buyer_ok && d.seller_ok {
                return Err(Error::WrongState);
            }
        } else {
            return Err(Error::NotParty);
        }
        d.state = State::Refunded;
        save(&env, id, &d);
        pay_out(&env, &d, false)?;
        emit(&env, symbol_short!("refunded"), id);
        Ok(())
    }

    /// The buyer or the seller freezes the automatic paths before the deadline. Only the arbiters can then decide.
    pub fn dispute(env: Env, id: u64, who: Address) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        who.require_auth();
        if d.state != State::Funded {
            return Err(Error::WrongState);
        }
        if who != d.buyer && who != d.seller {
            return Err(Error::NotParty);
        }
        if env.ledger().timestamp() >= d.deadline {
            return Err(Error::TooLate);
        }
        d.state = State::Disputed;
        save(&env, id, &d);
        emit(&env, symbol_short!("disputed"), id);
        Ok(())
    }

    /// The arbiter threshold decides a dispute: to the seller, or back to the buyer.
    pub fn resolve(env: Env, id: u64, to_seller: bool, signers: Vec<Address>) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        if d.state != State::Disputed {
            return Err(Error::WrongState);
        }
        check_signers(&env, &signers)?;
        d.state = if to_seller { State::Released } else { State::Refunded };
        save(&env, id, &d);
        pay_out(&env, &d, to_seller)?;
        emit(&env, symbol_short!("resolved"), id);
        Ok(())
    }

    /// Stops new deals and new deposits only. Release, refund, dispute and resolve always work.
    pub fn set_paused(env: Env, paused: bool, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        env.storage().instance().set(&Key::Paused, &paused);
        Ok(())
    }

    /// Queues a new arbiter set. It can be applied only after the timelock.
    pub fn queue_arbiters(env: Env, arbiters: Vec<Address>, threshold: u32, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        if !valid_set(&env, &arbiters, threshold) {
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

    pub fn get(env: Env, id: u64) -> Result<Deal, Error> {
        load(&env, id)
    }
    pub fn count(env: Env) -> u64 {
        env.storage().instance().get(&Key::Count).unwrap_or(0)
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
