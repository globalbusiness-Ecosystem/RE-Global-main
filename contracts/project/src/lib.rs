#![no_std]
#![allow(deprecated)] // events are published the same way as in the other contracts
//! RE Global project register: one contract per building project. Every unit has its own record, its own tranche of shares and
//! its own owner, keyed by its unit code, so recording a sale of one unit can never change another. It holds no money and no
//! token; the admin address writes what the platform sold. Design: docs/CONTRACT-PROJECT.md. No upgrade function.

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, symbol_short, Address, BytesN, Env, String};

pub const MAX_SHARES: u32 = 1_000_000;
pub const MAX_CODE_LEN: u32 = 32;
pub const MAX_HOLD_SECS: u64 = 30 * 24 * 60 * 60;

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
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Status {
    Available,
    Reserved,
    Sold,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Unit {
    pub number: u32,
    pub floor: i32,
    pub price: i128,
    pub shares: u32,
    pub sold: u32,
    pub owner: Option<Address>,
    pub held_by: Option<Address>,
    pub held_until: u64,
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

fn check_terms(price: i128, shares: u32) -> Result<(), Error> {
    if price <= 0 || shares == 0 || shares > MAX_SHARES {
        return Err(Error::BadAmount);
    }
    Ok(())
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

    pub fn register(env: Env, unit_id: String, number: u32, floor: i32, price: i128, shares: u32) -> Result<(), Error> {
        require_admin(&env);
        if unit_id.is_empty() || unit_id.len() > MAX_CODE_LEN {
            return Err(Error::BadConfig);
        }
        check_terms(price, shares)?;
        if env.storage().persistent().has(&Key::Unit(unit_id.clone())) {
            return Err(Error::Exists);
        }
        save(&env, &unit_id, &Unit { number, floor, price, shares, sold: 0, owner: None, held_by: None, held_until: 0 });
        env.events().publish((symbol_short!("unit"), unit_id), (number, floor, price, shares));
        Ok(())
    }

    /// Only a unit with nothing sold and no running reservation can change.
    pub fn update(env: Env, unit_id: String, number: u32, floor: i32, price: i128, shares: u32) -> Result<(), Error> {
        require_admin(&env);
        check_terms(price, shares)?;
        let u = load(&env, &unit_id)?;
        if u.sold > 0 || held(&env, &u) {
            return Err(Error::InUse);
        }
        save(&env, &unit_id, &Unit { number, floor, price, shares, sold: 0, owner: None, held_by: None, held_until: 0 });
        env.events().publish((symbol_short!("unit"), unit_id), (number, floor, price, shares));
        Ok(())
    }

    /// Locks a whole unit for one buyer until `until` (ledger time).
    pub fn reserve(env: Env, unit_id: String, buyer: Address, until: u64) -> Result<(), Error> {
        require_admin(&env);
        let mut u = load(&env, &unit_id)?;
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
        let sale_key = Key::Sale(payment);
        if env.storage().persistent().has(&sale_key) {
            return Err(Error::PaymentUsed);
        }
        let mut u = load(&env, &unit_id)?;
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

    pub fn set_admin(env: Env, new_admin: Address) {
        require_admin(&env);
        new_admin.require_auth();
        env.storage().instance().set(&Key::Admin, &new_admin);
        env.events().publish((symbol_short!("admin"),), new_admin);
    }

    pub fn admin(env: Env) -> Address {
        admin_of(&env)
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
