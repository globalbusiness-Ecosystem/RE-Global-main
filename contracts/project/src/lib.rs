#![no_std]
#![allow(deprecated)] // events are published the same way as in the other contracts
//! RE Global project register: one contract per building project. Every unit has its own record, its own tranche of shares and
//! its own owner, keyed by its unit code, so recording a sale of one unit can never change another. It holds no money and no
//! token; the admin address writes what the platform sold. The admin can stop the whole register or one unit, and hands control
//! over in two steps. Design: docs/CONTRACT-PROJECT.md. No upgrade function.

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, symbol_short, Address, BytesN, Env, String, Symbol, Vec};

pub const MAX_SHARES: u32 = 1_000_000;
pub const MAX_CODE_LEN: u32 = 32;
pub const MAX_HOLD_SECS: u64 = 30 * 24 * 60 * 60;
/// Units in one `register` call. Keeps the call well inside the network's per-transaction write limits.
pub const MAX_BATCH: u32 = 20;
pub const VERSION: u32 = 1;

const DAY: u32 = 17_280; // ledgers per day (5 s)
const TTL_MIN: u32 = 30 * DAY;
const TTL_MAX: u32 = 365 * DAY;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadConfig = 1,
    BadAmount = 2,
    NotFound = 3,
    Exists = 4,
    SoldOut = 5,
    Reserved = 6,
    InUse = 7,
    NotWhole = 8,
    PaymentUsed = 9,
    BadDeadline = 10,
    Paused = 11,
    NothingPending = 12,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Status {
    Available,
    Reserved,
    Sold,
    Paused,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Unit {
    pub number: u32,
    pub floor: i32,
    pub price: i128,
    pub currency: Symbol,
    pub shares: u32,
    pub sold: u32,
    pub owner: Option<Address>,
    pub held_by: Option<Address>,
    pub held_until: u64,
    pub paused: bool,
}

/// What the admin says about a unit when adding or changing it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UnitTerms {
    pub unit_id: String,
    pub number: u32,
    pub floor: i32,
    pub price: i128,
    pub currency: Symbol,
    pub shares: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sale {
    pub unit_id: String,
    pub buyer: Address,
    pub count: u32,
    pub void: bool,
}

#[contracttype]
enum Key {
    Admin,
    Pending,
    Paused,
    Code,
    Unit(String),
    Holding(String, Address),
    Sale(BytesN<32>),
}

#[contract]
pub struct ProjectRegister;

fn admin_of(env: &Env) -> Address {
    env.storage().instance().get(&Key::Admin).unwrap()
}

fn require_admin(env: &Env) {
    admin_of(env).require_auth();
    env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
}

fn bump(env: &Env, k: &Key) {
    env.storage().persistent().extend_ttl(k, TTL_MIN, TTL_MAX);
}

fn load(env: &Env, unit_id: &String) -> Result<Unit, Error> {
    env.storage().persistent().get(&Key::Unit(unit_id.clone())).ok_or(Error::NotFound)
}

fn save(env: &Env, unit_id: &String, u: &Unit) {
    let k = Key::Unit(unit_id.clone());
    env.storage().persistent().set(&k, u);
    bump(env, &k);
}

fn held(env: &Env, u: &Unit) -> bool {
    u.held_by.is_some() && env.ledger().timestamp() < u.held_until
}

fn holding_of(env: &Env, unit_id: &String, who: &Address) -> u32 {
    env.storage().persistent().get(&Key::Holding(unit_id.clone(), who.clone())).unwrap_or(0)
}

fn set_holding(env: &Env, unit_id: &String, who: &Address, count: u32) {
    let k = Key::Holding(unit_id.clone(), who.clone());
    if count == 0 {
        env.storage().persistent().remove(&k);
    } else {
        env.storage().persistent().set(&k, &count);
        bump(env, &k);
    }
}

fn is_paused(env: &Env) -> bool {
    env.storage().instance().get(&Key::Paused).unwrap_or(false)
}

fn require_running(env: &Env) -> Result<(), Error> {
    if is_paused(env) {
        return Err(Error::Paused);
    }
    Ok(())
}

fn check_terms(t: &UnitTerms) -> Result<(), Error> {
    if t.unit_id.is_empty() || t.unit_id.len() > MAX_CODE_LEN {
        return Err(Error::BadConfig);
    }
    if t.price <= 0 || t.shares == 0 || t.shares > MAX_SHARES {
        return Err(Error::BadAmount);
    }
    Ok(())
}

fn fresh(t: &UnitTerms, paused: bool) -> Unit {
    Unit {
        number: t.number,
        floor: t.floor,
        price: t.price,
        currency: t.currency.clone(),
        shares: t.shares,
        sold: 0,
        owner: None,
        held_by: None,
        held_until: 0,
        paused,
    }
}

fn announce(env: &Env, t: &UnitTerms) {
    env.events().publish((symbol_short!("unit"), t.unit_id.clone()), (t.number, t.floor, t.price, t.currency.clone(), t.shares));
}

#[contractimpl]
impl ProjectRegister {
    /// Runs once, when the contract is deployed. `code` is the short code of the project.
    pub fn __constructor(env: Env, admin: Address, code: String) -> Result<(), Error> {
        if code.is_empty() || code.len() > MAX_CODE_LEN {
            return Err(Error::BadConfig);
        }
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::Code, &code);
        Ok(())
    }

    /// Adds up to `MAX_BATCH` units. All or nothing: one refused unit cancels the call.
    pub fn register(env: Env, units: Vec<UnitTerms>) -> Result<(), Error> {
        require_admin(&env);
        require_running(&env)?;
        if units.is_empty() || units.len() > MAX_BATCH {
            return Err(Error::BadConfig);
        }
        for t in units.iter() {
            check_terms(&t)?;
            if env.storage().persistent().has(&Key::Unit(t.unit_id.clone())) {
                return Err(Error::Exists);
            }
            save(&env, &t.unit_id, &fresh(&t, false));
            announce(&env, &t);
        }
        Ok(())
    }

    /// Only a unit with nothing sold and no running reservation can change. A stopped unit stays stopped.
    pub fn update(env: Env, terms: UnitTerms) -> Result<(), Error> {
        require_admin(&env);
        require_running(&env)?;
        check_terms(&terms)?;
        let u = load(&env, &terms.unit_id)?;
        if u.sold > 0 || held(&env, &u) {
            return Err(Error::InUse);
        }
        save(&env, &terms.unit_id, &fresh(&terms, u.paused));
        announce(&env, &terms);
        Ok(())
    }

    /// Stops the whole register: no unit is added, changed, reserved or sold. Releases and refunds (`void_sale`) still work.
    pub fn set_paused(env: Env, paused: bool) {
        require_admin(&env);
        env.storage().instance().set(&Key::Paused, &paused);
        env.events().publish((symbol_short!("paused"),), paused);
    }

    /// Stops reservations and sales of one unit.
    pub fn set_unit_paused(env: Env, unit_id: String, paused: bool) -> Result<(), Error> {
        require_admin(&env);
        let mut u = load(&env, &unit_id)?;
        u.paused = paused;
        save(&env, &unit_id, &u);
        env.events().publish((symbol_short!("paused"), unit_id), paused);
        Ok(())
    }

    pub fn reserve(env: Env, unit_id: String, buyer: Address, until: u64) -> Result<(), Error> {
        require_admin(&env);
        require_running(&env)?;
        let mut u = load(&env, &unit_id)?;
        if u.paused {
            return Err(Error::Paused);
        }
        if u.shares != 1 {
            return Err(Error::NotWhole);
        }
        if u.sold >= u.shares {
            return Err(Error::SoldOut);
        }
        if held(&env, &u) && u.held_by != Some(buyer.clone()) {
            return Err(Error::Reserved);
        }
        let now = env.ledger().timestamp();
        if until <= now || until > now + MAX_HOLD_SECS {
            return Err(Error::BadDeadline);
        }
        u.held_by = Some(buyer.clone());
        u.held_until = until;
        save(&env, &unit_id, &u);
        env.events().publish((symbol_short!("reserved"), unit_id), (buyer, until));
        Ok(())
    }

    pub fn release(env: Env, unit_id: String) -> Result<(), Error> {
        require_admin(&env);
        let mut u = load(&env, &unit_id)?;
        u.held_by = None;
        u.held_until = 0;
        save(&env, &unit_id, &u);
        env.events().publish((symbol_short!("released"), unit_id), ());
        Ok(())
    }

    /// Records that `buyer` paid for `count` shares of this unit (1 of 1 for a unit sold whole).
    pub fn record_sale(env: Env, unit_id: String, buyer: Address, count: u32, payment: BytesN<32>) -> Result<(), Error> {
        require_admin(&env);
        require_running(&env)?;
        let sale_key = Key::Sale(payment);
        if env.storage().persistent().has(&sale_key) {
            return Err(Error::PaymentUsed);
        }
        let mut u = load(&env, &unit_id)?;
        if u.paused {
            return Err(Error::Paused);
        }
        if count == 0 {
            return Err(Error::BadAmount);
        }
        if count > u.shares - u.sold {
            return Err(Error::SoldOut);
        }
        if held(&env, &u) && u.held_by != Some(buyer.clone()) {
            return Err(Error::Reserved);
        }
        let mine = holding_of(&env, &unit_id, &buyer) + count;
        set_holding(&env, &unit_id, &buyer, mine);
        u.sold += count;
        if mine == u.shares {
            u.owner = Some(buyer.clone());
        }
        u.held_by = None;
        u.held_until = 0;
        save(&env, &unit_id, &u);
        env.storage().persistent().set(&sale_key, &Sale { unit_id: unit_id.clone(), buyer: buyer.clone(), count, void: false });
        bump(&env, &sale_key);
        env.events().publish((symbol_short!("sale"), unit_id), (buyer, count));
        Ok(())
    }

    /// Reverses one sale, for a refund. The sale stays on record and its payment can never be used again.
    pub fn void_sale(env: Env, payment: BytesN<32>) -> Result<(), Error> {
        require_admin(&env);
        let k = Key::Sale(payment);
        let mut s: Sale = env.storage().persistent().get(&k).ok_or(Error::NotFound)?;
        if s.void {
            return Err(Error::PaymentUsed);
        }
        let mut u = load(&env, &s.unit_id)?;
        let left = holding_of(&env, &s.unit_id, &s.buyer) - s.count;
        set_holding(&env, &s.unit_id, &s.buyer, left);
        u.sold -= s.count;
        if u.owner == Some(s.buyer.clone()) {
            u.owner = None;
        }
        save(&env, &s.unit_id, &u);
        s.void = true;
        env.storage().persistent().set(&k, &s);
        bump(&env, &k);
        env.events().publish((symbol_short!("voided"), s.unit_id), (s.buyer, s.count));
        Ok(())
    }

    /// First step of handing over control. Nothing changes until the new address accepts, so a mistyped address costs nothing.
    pub fn propose_admin(env: Env, new_admin: Address) {
        require_admin(&env);
        env.storage().instance().set(&Key::Pending, &new_admin);
        env.events().publish((symbol_short!("proposed"),), new_admin);
    }

    /// Second step, signed by the proposed address.
    pub fn accept_admin(env: Env) -> Result<(), Error> {
        let next: Address = env.storage().instance().get(&Key::Pending).ok_or(Error::NothingPending)?;
        next.require_auth();
        env.storage().instance().set(&Key::Admin, &next);
        env.storage().instance().remove(&Key::Pending);
        env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
        env.events().publish((symbol_short!("admin"),), next);
        Ok(())
    }

    pub fn cancel_admin(env: Env) -> Result<(), Error> {
        require_admin(&env);
        if !env.storage().instance().has(&Key::Pending) {
            return Err(Error::NothingPending);
        }
        env.storage().instance().remove(&Key::Pending);
        Ok(())
    }

    pub fn admin(env: Env) -> Address {
        admin_of(&env)
    }
    pub fn pending_admin(env: Env) -> Option<Address> {
        env.storage().instance().get(&Key::Pending)
    }
    pub fn paused(env: Env) -> bool {
        is_paused(&env)
    }
    pub fn version(_env: Env) -> u32 {
        VERSION
    }
    pub fn code(env: Env) -> String {
        env.storage().instance().get(&Key::Code).unwrap()
    }
    pub fn unit(env: Env, unit_id: String) -> Result<Unit, Error> {
        load(&env, &unit_id)
    }
    pub fn status(env: Env, unit_id: String) -> Result<Status, Error> {
        let u = load(&env, &unit_id)?;
        Ok(if u.sold >= u.shares {
            Status::Sold
        } else if u.paused || is_paused(&env) {
            Status::Paused
        } else if held(&env, &u) {
            Status::Reserved
        } else {
            Status::Available
        })
    }
    pub fn holding(env: Env, unit_id: String, who: Address) -> u32 {
        holding_of(&env, &unit_id, &who)
    }
    pub fn sale(env: Env, payment: BytesN<32>) -> Option<Sale> {
        env.storage().persistent().get(&Key::Sale(payment))
    }
    /// Anyone may pay to keep a unit's record from being archived.
    pub fn extend_ttl(env: Env, unit_id: String) -> Result<(), Error> {
        load(&env, &unit_id)?;
        env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
        bump(&env, &Key::Unit(unit_id));
        Ok(())
    }
}

#[cfg(test)]
mod test;
