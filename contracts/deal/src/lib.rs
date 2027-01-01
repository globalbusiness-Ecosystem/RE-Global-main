#![no_std]
//! RE Global deal contract v2: one buyer, 1 to 8 payees with exact shares, 1 to 10 milestones, one allowed token per deal.
//! The platform never holds the money. Every payout is the sum of exact pieces: fee, one piece per payee, and the rounding
//! leftover goes to one named payee, so nothing is ever lost or created. Arbiters can only choose how a disputed amount is
//! divided between the buyer and the payees. Design: docs/CONTRACT-DEAL-V2.md. Immutable: there is no upgrade function.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env, IntoVal, Val, Vec,
};

/// Highest service fee any deal may carry: 5%. A code constant, nobody can raise it.
pub const MAX_FEE_BPS: u32 = 500;
pub const MIN_DEADLINE_SECS: u64 = 60;
/// Longest deadline a deal may have: 180 days.
pub const MAX_DEADLINE_SECS: u64 = 180 * 24 * 60 * 60;
/// A change that can raise risk (new arbiters, a new token, higher caps) waits this long: 48 hours.
pub const TIMELOCK_SECS: u64 = 48 * 60 * 60;
/// If the arbiters have not decided a dispute after this long, anyone may split the frozen money half and half.
pub const DISPUTE_EXPIRY_SECS: u64 = 60 * 24 * 60 * 60;
pub const MAX_ARBITERS: u32 = 9;
pub const MAX_PAYEES: u32 = 8;
pub const MAX_MILESTONES: u32 = 10;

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
    BadPayees = 16,
    BadMilestones = 17,
    TokenNotAllowed = 18,
    OverCap = 19,
    NothingOwed = 20,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum State {
    Created,
    Funded,
    Disputed,
    Completed,
    Refunded,
    Resolved,
    Expired,
    Cancelled,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum MState {
    Open,
    Released,
    Refunded,
    Settled,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payee {
    pub addr: Address,
    pub bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Milestone {
    pub amount: i128,
    pub buyer_ok: bool,
    pub lead_ok: bool,
    pub state: MState,
}

/// `payees[0]` is the lead payee: it approves milestones with the buyer, may open a dispute and may refund.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deal {
    pub buyer: Address,
    pub token: Address,
    pub payees: Vec<Payee>,
    pub remainder: u32,
    pub milestones: Vec<Milestone>,
    pub price: i128,
    pub deadline: u64,
    pub fee_bps: u32,
    pub fee_to: Address,
    pub state: State,
    pub disputed_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TokenInfo {
    pub per_deal: i128,
    pub total: i128,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingToken {
    pub per_deal: i128,
    pub total: i128,
    pub eta: u64,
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
    Token(Address),
    QToken(Address),
    Committed(Address),
    Owed(Address, Address),
}

#[contract]
pub struct DealContract;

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

fn token_info(env: &Env, token: &Address) -> Option<TokenInfo> {
    let k = Key::Token(token.clone());
    let v: Option<TokenInfo> = env.storage().persistent().get(&k);
    if v.is_some() {
        env.storage().persistent().extend_ttl(&k, TTL_MIN, TTL_MAX);
    }
    v
}

fn set_token_info(env: &Env, token: &Address, info: &TokenInfo) {
    let k = Key::Token(token.clone());
    env.storage().persistent().set(&k, info);
    env.storage().persistent().extend_ttl(&k, TTL_MIN, TTL_MAX);
}

fn committed(env: &Env, token: &Address) -> i128 {
    let k = Key::Committed(token.clone());
    let v: i128 = env.storage().persistent().get(&k).unwrap_or(0);
    if v != 0 {
        env.storage().persistent().extend_ttl(&k, TTL_MIN, TTL_MAX);
    }
    v
}

fn set_committed(env: &Env, token: &Address, v: i128) {
    let k = Key::Committed(token.clone());
    env.storage().persistent().set(&k, &v);
    env.storage().persistent().extend_ttl(&k, TTL_MIN, TTL_MAX);
}

fn add_committed(env: &Env, token: &Address, amount: i128) -> Result<(), Error> {
    let v = committed(env, token).checked_add(amount).ok_or(Error::Overflow)?;
    set_committed(env, token, v);
    Ok(())
}

fn sub_committed(env: &Env, token: &Address, amount: i128) -> Result<(), Error> {
    let v = committed(env, token).checked_sub(amount).ok_or(Error::Overflow)?;
    set_committed(env, token, v);
    Ok(())
}

/// fee = amount * fee_bps / 10000, rounded down.
pub fn fee_of(amount: i128, fee_bps: u32) -> Result<i128, Error> {
    amount.checked_mul(fee_bps as i128).map(|x| x / 10_000).ok_or(Error::Overflow)
}

/// What a deal still holds: the milestones that are not yet closed.
pub fn open_sum(d: &Deal) -> i128 {
    let mut s: i128 = 0;
    for m in d.milestones.iter() {
        if m.state == MState::Open {
            s += m.amount;
        }
    }
    s
}

/// When no milestone is open any more the deal is over: Completed if something was paid, Refunded if nothing was.
fn close_if_done(d: &mut Deal) {
    let (mut open, mut paid) = (false, false);
    for m in d.milestones.iter() {
        match m.state {
            MState::Open => open = true,
            MState::Released => paid = true,
            _ => {}
        }
    }
    if !open {
        d.state = if paid { State::Completed } else { State::Refunded };
    }
}

fn lead(d: &Deal) -> Address {
    d.payees.get(0).unwrap().addr
}

/// Sends `amount` of `token` to `to`. A recipient that cannot receive (no trustline, frozen by the issuer, account gone) must not
/// block the others or keep the deal open: the amount is kept under their name and `claim` sends it to them, and only to them.
fn send(env: &Env, token: &Address, to: &Address, amount: i128) -> Result<(), Error> {
    let t = token::Client::new(env, token);
    if matches!(t.try_transfer(&env.current_contract_address(), to, &amount), Ok(Ok(()))) {
        return Ok(());
    }
    let k = Key::Owed(token.clone(), to.clone());
    let v = owed_to(env, token, to).checked_add(amount).ok_or(Error::Overflow)?;
    env.storage().persistent().set(&k, &v);
    env.storage().persistent().extend_ttl(&k, TTL_MIN, TTL_MAX);
    emit(env, symbol_short!("owed"), (token.clone(), to.clone(), amount));
    Ok(())
}

fn owed_to(env: &Env, token: &Address, who: &Address) -> i128 {
    env.storage().persistent().get(&Key::Owed(token.clone(), who.clone())).unwrap_or(0)
}

/// Pays `amount` to the payees: the fee first, then one piece per payee. The remainder payee gets what the floors left,
/// so fee + pieces == amount exactly. These are the only transfers to payees and to the fee address.
fn pay_payees(env: &Env, d: &Deal, amount: i128) -> Result<(), Error> {
    if amount <= 0 {
        return Ok(());
    }
    let fee = fee_of(amount, d.fee_bps)?;
    let net = amount - fee;
    let mut given: i128 = 0;
    for i in 0..d.payees.len() {
        if i == d.remainder {
            continue;
        }
        let p = d.payees.get(i).unwrap();
        let piece = net.checked_mul(p.bps as i128).ok_or(Error::Overflow)? / 10_000;
        given += piece;
        if piece > 0 {
            send(env, &d.token, &p.addr, piece)?;
        }
    }
    let rest = net - given;
    if rest > 0 {
        send(env, &d.token, &d.payees.get(d.remainder).unwrap().addr, rest)?;
    }
    if fee > 0 {
        send(env, &d.token, &d.fee_to, fee)?;
    }
    Ok(())
}

fn pay_buyer(env: &Env, d: &Deal, amount: i128) -> Result<(), Error> {
    if amount > 0 {
        send(env, &d.token, &d.buyer, amount)?;
    }
    Ok(())
}

/// Moves every open milestone to `to` and returns how much they held.
fn close_open(d: &mut Deal, to: MState) -> i128 {
    let mut sum: i128 = 0;
    for i in 0..d.milestones.len() {
        let mut m = d.milestones.get(i).unwrap();
        if m.state == MState::Open {
            sum += m.amount;
            m.state = to;
            d.milestones.set(i, m);
        }
    }
    sum
}

#[allow(deprecated)]
fn emit<D: IntoVal<Env, Val>>(env: &Env, name: soroban_sdk::Symbol, data: D) {
    env.events().publish((symbol_short!("deal"), name), data);
}

fn check_payees(buyer: &Address, payees: &Vec<Payee>, remainder: u32) -> Result<(), Error> {
    let n = payees.len();
    if n == 0 || n > MAX_PAYEES || remainder >= n {
        return Err(Error::BadPayees);
    }
    let mut sum: u32 = 0;
    for i in 0..n {
        let p = payees.get(i).unwrap();
        if p.bps == 0 || p.bps > 10_000 {
            return Err(Error::BadPayees);
        }
        if p.addr == *buyer {
            return Err(Error::SamePerson);
        }
        for j in (i + 1)..n {
            if payees.get(j).unwrap().addr == p.addr {
                return Err(Error::BadPayees);
            }
        }
        sum += p.bps;
    }
    if sum != 10_000 {
        return Err(Error::BadPayees);
    }
    Ok(())
}

#[contractimpl]
impl DealContract {
    /// Runs once, when the contract is deployed. Sets the arbiters and the threshold. No token is allowed until one is queued and applied.
    pub fn __constructor(env: Env, arbiters: Vec<Address>, threshold: u32) -> Result<(), Error> {
        if !valid_set(&arbiters, threshold) {
            return Err(Error::BadConfig);
        }
        env.storage().instance().set(&Key::Arbiters, &arbiters);
        env.storage().instance().set(&Key::Threshold, &threshold);
        env.storage().instance().set(&Key::Count, &0u64);
        Ok(())
    }

    /// Fixes the terms of a deal. The price is the sum of the milestones. The fee and the shares are copied into the deal and can never change for it.
    /// The caps are checked here, once: after this a lower cap never stops the deal.
    #[allow(clippy::too_many_arguments)]
    pub fn create(
        env: Env, buyer: Address, token: Address, payees: Vec<Payee>, remainder: u32, milestones: Vec<i128>,
        deadline: u64, fee_bps: u32, fee_to: Address,
    ) -> Result<u64, Error> {
        buyer.require_auth();
        if is_paused(&env) {
            return Err(Error::Paused);
        }
        let info = token_info(&env, &token).ok_or(Error::TokenNotAllowed)?;
        if info.paused {
            return Err(Error::Paused);
        }
        check_payees(&buyer, &payees, remainder)?;
        let n = milestones.len();
        if n == 0 || n > MAX_MILESTONES {
            return Err(Error::BadMilestones);
        }
        let mut price: i128 = 0;
        let mut list: Vec<Milestone> = Vec::new(&env);
        for a in milestones.iter() {
            if a <= 0 {
                return Err(Error::BadAmount);
            }
            price = price.checked_add(a).ok_or(Error::Overflow)?;
            list.push_back(Milestone { amount: a, buyer_ok: false, lead_ok: false, state: MState::Open });
        }
        if fee_bps > MAX_FEE_BPS {
            return Err(Error::FeeTooHigh);
        }
        let now = env.ledger().timestamp();
        if deadline < now.saturating_add(MIN_DEADLINE_SECS) || deadline - now > MAX_DEADLINE_SECS {
            return Err(Error::BadDeadline);
        }
        fee_of(price, fee_bps)?;
        if price > info.per_deal || committed(&env, &token).checked_add(price).ok_or(Error::Overflow)? > info.total {
            return Err(Error::OverCap);
        }
        add_committed(&env, &token, price)?;
        let id: u64 = env.storage().instance().get(&Key::Count).unwrap_or(0) + 1;
        env.storage().instance().set(&Key::Count, &id);
        let d = Deal {
            buyer, token, payees, remainder, milestones: list, price, deadline, fee_bps, fee_to,
            state: State::Created, disputed_at: 0,
        };
        save(&env, id, &d);
        emit(&env, symbol_short!("created"), id);
        Ok(id)
    }

    /// The buyer deposits exactly the price. A pause stops this; a lower cap does not.
    pub fn fund(env: Env, id: u64) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        d.buyer.require_auth();
        if is_paused(&env) || token_info(&env, &d.token).map(|i| i.paused).unwrap_or(true) {
            return Err(Error::Paused);
        }
        if d.state != State::Created {
            return Err(Error::WrongState);
        }
        if env.ledger().timestamp() >= d.deadline {
            return Err(Error::TooLate);
        }
        token::Client::new(&env, &d.token).transfer(&d.buyer, env.current_contract_address(), &d.price);
        d.state = State::Funded;
        save(&env, id, &d);
        emit(&env, symbol_short!("funded"), id);
        Ok(())
    }

    /// The buyer or the lead payee agrees to release one milestone. Only before the deadline, and not during a dispute.
    pub fn approve(env: Env, id: u64, milestone: u32, who: Address) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        who.require_auth();
        if d.state != State::Funded {
            return Err(Error::WrongState);
        }
        if env.ledger().timestamp() >= d.deadline {
            return Err(Error::TooLate);
        }
        let mut m = d.milestones.get(milestone).ok_or(Error::BadMilestones)?;
        if m.state != MState::Open {
            return Err(Error::WrongState);
        }
        if who == d.buyer {
            m.buyer_ok = true;
        } else if who == lead(&d) {
            m.lead_ok = true;
        } else {
            return Err(Error::NotParty);
        }
        d.milestones.set(milestone, m);
        save(&env, id, &d);
        emit(&env, symbol_short!("approved"), id);
        Ok(())
    }

    /// Anyone may call this once both agreed on that milestone: the money goes only to the payees and the fee address fixed in the deal.
    pub fn release(env: Env, id: u64, milestone: u32) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        if d.state != State::Funded {
            return Err(Error::WrongState);
        }
        let mut m = d.milestones.get(milestone).ok_or(Error::BadMilestones)?;
        if m.state != MState::Open {
            return Err(Error::WrongState);
        }
        if !(m.buyer_ok && m.lead_ok) {
            return Err(Error::NotAgreed);
        }
        let amount = m.amount;
        m.state = MState::Released;
        d.milestones.set(milestone, m);
        close_if_done(&mut d);
        save(&env, id, &d);
        sub_committed(&env, &d.token, amount)?;
        pay_payees(&env, &d, amount)?;
        emit(&env, symbol_short!("released"), id);
        Ok(())
    }

    /// The lead payee may return everything still open to the buyer at any time (always safe for the buyer).
    /// The buyer may take back, after the deadline, the open milestones that both sides have not agreed on.
    pub fn refund(env: Env, id: u64, who: Address) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        who.require_auth();
        if d.state != State::Funded && d.state != State::Disputed {
            return Err(Error::WrongState);
        }
        let mut back: i128 = 0;
        if who == lead(&d) {
            back = close_open(&mut d, MState::Refunded);
        } else if who == d.buyer {
            if d.state != State::Funded {
                return Err(Error::WrongState);
            }
            if env.ledger().timestamp() < d.deadline {
                return Err(Error::TooEarly);
            }
            for i in 0..d.milestones.len() {
                let mut m = d.milestones.get(i).unwrap();
                if m.state == MState::Open && !(m.buyer_ok && m.lead_ok) {
                    back += m.amount;
                    m.state = MState::Refunded;
                    d.milestones.set(i, m);
                }
            }
            if back == 0 {
                return Err(Error::WrongState);
            }
        } else {
            return Err(Error::NotParty);
        }
        close_if_done(&mut d);
        save(&env, id, &d);
        sub_committed(&env, &d.token, back)?;
        pay_buyer(&env, &d, back)?;
        emit(&env, symbol_short!("refunded"), id);
        Ok(())
    }

    /// The buyer or the lead payee freezes the milestones not yet released, before the deadline. Only the arbiters, or the 60 days, can then decide.
    pub fn dispute(env: Env, id: u64, who: Address) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        who.require_auth();
        if d.state != State::Funded {
            return Err(Error::WrongState);
        }
        if who != d.buyer && who != lead(&d) {
            return Err(Error::NotParty);
        }
        let now = env.ledger().timestamp();
        if now >= d.deadline {
            return Err(Error::TooLate);
        }
        d.state = State::Disputed;
        d.disputed_at = now;
        save(&env, id, &d);
        emit(&env, symbol_short!("disputed"), id);
        Ok(())
    }

    /// The arbiter threshold divides the frozen money: `buyer_part` back to the buyer (0 up to all of it), the rest to the payees by their shares.
    /// There is no other recipient to choose.
    pub fn resolve(env: Env, id: u64, buyer_part: i128, signers: Vec<Address>) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        if d.state != State::Disputed {
            return Err(Error::WrongState);
        }
        check_signers(&env, &signers)?;
        let frozen = open_sum(&d);
        if buyer_part < 0 || buyer_part > frozen {
            return Err(Error::BadAmount);
        }
        close_open(&mut d, MState::Settled);
        d.state = State::Resolved;
        save(&env, id, &d);
        sub_committed(&env, &d.token, frozen)?;
        pay_buyer(&env, &d, buyer_part)?;
        pay_payees(&env, &d, frozen - buyer_part)?;
        emit(&env, symbol_short!("resolved"), id);
        Ok(())
    }

    /// Anyone may call this 60 days after a dispute if the arbiters did not decide: the frozen money is split half and half
    /// (the buyer gets the odd unit), the payees' half by their shares. A missing arbiter can never keep money locked forever.
    pub fn expire_dispute(env: Env, id: u64) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        if d.state != State::Disputed {
            return Err(Error::WrongState);
        }
        if env.ledger().timestamp() < d.disputed_at.saturating_add(DISPUTE_EXPIRY_SECS) {
            return Err(Error::TooEarly);
        }
        let frozen = open_sum(&d);
        let to_payees = frozen / 2;
        close_open(&mut d, MState::Settled);
        d.state = State::Expired;
        save(&env, id, &d);
        sub_committed(&env, &d.token, frozen)?;
        pay_buyer(&env, &d, frozen - to_payees)?;
        pay_payees(&env, &d, to_payees)?;
        emit(&env, symbol_short!("expired"), id);
        Ok(())
    }

    /// A deal that was never funded can be dropped: by the buyer at any time, by anyone after its deadline. It frees its place under the caps.
    pub fn cancel(env: Env, id: u64) -> Result<(), Error> {
        let mut d = load(&env, id)?;
        if d.state != State::Created {
            return Err(Error::WrongState);
        }
        if env.ledger().timestamp() < d.deadline {
            d.buyer.require_auth();
        }
        let price = d.price;
        d.state = State::Cancelled;
        save(&env, id, &d);
        sub_committed(&env, &d.token, price)?;
        emit(&env, symbol_short!("cancelled"), id);
        Ok(())
    }

    /// Sends `who` what a payout could not deliver to them. Anyone may call it; the money goes only to `who`. A pause never stops it.
    pub fn claim(env: Env, token: Address, who: Address) -> Result<i128, Error> {
        let amount = owed_to(&env, &token, &who);
        if amount <= 0 {
            return Err(Error::NothingOwed);
        }
        env.storage().persistent().remove(&Key::Owed(token.clone(), who.clone()));
        token::Client::new(&env, &token).transfer(&env.current_contract_address(), &who, &amount);
        emit(&env, symbol_short!("claimed"), (token, who, amount));
        Ok(amount)
    }

    /// Stops new deals and new deposits only. Approve, release, refund, dispute, resolve, expire and cancel always work.
    pub fn set_paused(env: Env, paused: bool, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        env.storage().instance().set(&Key::Paused, &paused);
        emit(&env, symbol_short!("paused"), paused);
        Ok(())
    }

    /// The same, for one token only.
    pub fn set_token_paused(env: Env, token: Address, paused: bool, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        let mut info = token_info(&env, &token).ok_or(Error::TokenNotAllowed)?;
        info.paused = paused;
        set_token_info(&env, &token, &info);
        emit(&env, symbol_short!("paused"), token);
        Ok(())
    }

    /// Lowers the caps of a token at once. It can only lower, and it never touches a deal that already exists.
    pub fn lower_caps(env: Env, token: Address, per_deal: i128, total: i128, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        let mut info = token_info(&env, &token).ok_or(Error::TokenNotAllowed)?;
        if per_deal <= 0 || total < per_deal || per_deal > info.per_deal || total > info.total {
            return Err(Error::BadConfig);
        }
        info.per_deal = per_deal;
        info.total = total;
        set_token_info(&env, &token, &info);
        // A raise queued before this lowering would undo it when applied: it is dropped and has to be queued again.
        env.storage().persistent().remove(&Key::QToken(token.clone()));
        emit(&env, symbol_short!("cap"), token);
        Ok(())
    }

    /// Queues a new token, or new (higher) caps for a listed one. It is applied only after the timelock.
    pub fn queue_token(env: Env, token: Address, per_deal: i128, total: i128, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        if per_deal <= 0 || total < per_deal {
            return Err(Error::BadConfig);
        }
        let eta = env.ledger().timestamp() + TIMELOCK_SECS;
        let k = Key::QToken(token.clone());
        env.storage().persistent().set(&k, &PendingToken { per_deal, total, eta });
        env.storage().persistent().extend_ttl(&k, TTL_MIN, TTL_MAX);
        emit(&env, symbol_short!("q_token"), (token, per_deal, total, eta));
        Ok(())
    }

    pub fn cancel_token(env: Env, token: Address, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        env.storage().persistent().remove(&Key::QToken(token.clone()));
        emit(&env, symbol_short!("x_token"), token);
        Ok(())
    }

    /// Anyone may apply a queued token once the timelock has passed.
    pub fn apply_token(env: Env, token: Address) -> Result<(), Error> {
        let k = Key::QToken(token.clone());
        let p: PendingToken = env.storage().persistent().get(&k).ok_or(Error::NothingQueued)?;
        if env.ledger().timestamp() < p.eta {
            return Err(Error::TooEarly);
        }
        let paused = token_info(&env, &token).map(|i| i.paused).unwrap_or(false);
        set_token_info(&env, &token, &TokenInfo { per_deal: p.per_deal, total: p.total, paused });
        env.storage().persistent().remove(&k);
        emit(&env, symbol_short!("token"), token);
        Ok(())
    }

    /// Queues a new arbiter set. It can be applied only after the timelock.
    pub fn queue_arbiters(env: Env, arbiters: Vec<Address>, threshold: u32, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        if !valid_set(&arbiters, threshold) {
            return Err(Error::BadConfig);
        }
        let eta = env.ledger().timestamp() + TIMELOCK_SECS;
        env.storage().instance().set(&Key::Queued, &Pending { arbiters: arbiters.clone(), threshold, eta });
        emit(&env, symbol_short!("q_arbs"), (arbiters, threshold, eta));
        Ok(())
    }

    pub fn cancel_arbiters(env: Env, signers: Vec<Address>) -> Result<(), Error> {
        check_signers(&env, &signers)?;
        env.storage().instance().remove(&Key::Queued);
        emit(&env, symbol_short!("x_arbs"), ());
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
        emit(&env, symbol_short!("arbiters"), p.threshold);
        Ok(())
    }

    pub fn get(env: Env, id: u64) -> Result<Deal, Error> {
        load(&env, id)
    }
    pub fn count(env: Env) -> u64 {
        env.storage().instance().get(&Key::Count).unwrap_or(0)
    }
    /// What the open deals of a token still owe or may still ask for (created deals count too: they hold a place under the caps).
    pub fn locked(env: Env, token: Address) -> i128 {
        committed(&env, &token)
    }
    /// What `claim` would send to `who`.
    pub fn owed(env: Env, token: Address, who: Address) -> i128 {
        owed_to(&env, &token, &who)
    }
    pub fn token_info(env: Env, token: Address) -> Option<TokenInfo> {
        token_info(&env, &token)
    }
    pub fn queued_token(env: Env, token: Address) -> Option<PendingToken> {
        env.storage().persistent().get(&Key::QToken(token))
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
