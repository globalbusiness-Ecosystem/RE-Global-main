#!/usr/bin/env bash
# Pi TESTNET: the deal contract must REFUSE what it should refuse, with the right error code, and settle disputes exactly.
# Keys come from your own `stellar keys` identities, go to node through the environment only: never printed, never written.
#   bash scripts/failure-tests.sh <checks|full>
#   checks: only simulations (nothing is sent, nothing is spent): bad create arguments are refused.
#   full:   checks + real deals: a stranger, early/late actions, a refund, a dispute resolved by 2 of 3 arbiters, wrong signers, wrong amounts.
# Uses: buyer2 (buyer, from scripts/buyer-test-deal.sh), payee, feeto, arb2, arb3. The buyer needs about 0.25 TREH and a little Pi. Exit code 1 if any check fails.
set -uo pipefail
STEP=${1:-}
case "$STEP" in checks|full) ;; *) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 2;; esac

DEAL=${DEAL_CONTRACT:-CAXT2LKOPSM3XJMSIQVABVHRQ4HTPRQH342IJWF44MD4WWNXZGYOVMK5}
TOKEN=${TOKEN_ID:-CBZCWZGZRX36OQXWL3QCH5XOON5EY5PPWEGMXINESZ37BXRLZK5WVC4D}
ISSUER=${ISSUER:-GA5XD4MINYVVLGCNASLDIP2C23BD6UD4J5AOYX2C6JDAMTKYDYICOOQJ}
HORIZON=${HORIZON:-https://api.testnet.minepi.com}
AMOUNT=1000000
export INCLUSION_FEE=${INCLUSION_FEE:-1000000}

secret() { stellar keys secret "$1" 2>/dev/null || stellar keys show "$1" 2>/dev/null; }
addr() { stellar keys address "$1" 2>/dev/null; }
B=$(addr buyer2); P=$(addr payee); F=$(addr feeto); A2=$(addr arb2); A3=$(addr arb3)
for v in B P F A2 A3; do [[ "${!v}" =~ ^G[A-Z2-7]{55}$ ]] || { echo "STOP: identity for $v not found (stellar keys)"; exit 1; }; done
export KEY_BUYER2; KEY_BUYER2=$(secret buyer2)
export KEY_PAYEE; KEY_PAYEE=$(secret payee)
export KEY_ARB2; KEY_ARB2=$(secret arb2)
export KEY_ARB3; KEY_ARB3=$(secret arb3)
for v in KEY_BUYER2 KEY_PAYEE KEY_ARB2 KEY_ARB3; do [ -n "${!v}" ] || { echo "STOP: no secret for $v"; exit 1; }; done

PASS=0; FAILN=0
ok() { PASS=$((PASS+1)); echo "PASS  $1"; }
bad() { FAILN=$((FAILN+1)); echo "FAIL  $1"; }
inv() { # inv <KEYNAME> <fn> <args json> [--read]   (the key signs and pays)
  local k=$1 fn=$2 a=$3; shift 3
  node scripts/arbiter-invoke.mjs "$DEAL" "$fn" "$a" --signers "$k" --source "$k" "$@" 2>&1
}
inv2() { # two arbiters sign
  local fn=$1 a=$2; shift 2
  node scripts/arbiter-invoke.mjs "$DEAL" "$fn" "$a" --signers KEY_ARB2,KEY_ARB3 --source KEY_ARB2 "$@" 2>&1
}
code_of() { grep -o 'Error(Contract, #[0-9]*)' <<<"$1" | head -1 | grep -o '[0-9]*'; }
# expect_refused <name> <code> <output of a --read (simulation) call>: nothing was sent either way
expect_refused() { local got; got=$(code_of "$3"); if [ "$got" = "$2" ]; then ok "$1 (refused, #$2)"; else bad "$1 (expected #$2, got: ${got:-$(tail -1 <<<"$3" | cut -c1-120)})"; fi; }
expect_ok() { if grep -q 'RESULT=ok' <<<"$2"; then ok "$1"; else bad "$1: $(tail -2 <<<"$2" | tr '\n' ' ' | cut -c1-200)"; fi; }
treh() { curl -fsS "$HORIZON/accounts/$1" | python3 -c 'import sys,json
d=json.load(sys.stdin)
b=[x["balance"] for x in d["balances"] if x.get("asset_code")=="TREH" and x.get("asset_issuer")=="'"$ISSUER"'"]
print(b[0] if b else "0")'; }
st() { local x; x=$(treh "$1"); x=${x/./}; echo $((10#$x)); }
dl() { echo $(( $(date -u +%s) + 86400 )); }
create_args() { # create_args <buyer> <token> <payees json> <remainder> <milestones json> <deadline> <fee_bps>
  echo "[[\"address\",\"$1\"],[\"address\",\"$2\"],[\"vec:payee\",$3],[\"u32\",$4],[\"vec:i128\",$5],[\"u64\",\"$6\"],[\"u32\",$7],[\"address\",\"$F\"]]"
}
PAYEES="[{\"addr\":\"$P\",\"bps\":10000}]"
newdeal() { # prints the new deal number, creates it for real
  local o n
  o=$(inv KEY_BUYER2 create "$(create_args "$B" "$TOKEN" "$PAYEES" 0 "[\"$AMOUNT\"]" "$(dl)" 100)")
  grep -q 'RESULT=ok' <<<"$o" || { echo "STOP: create failed: $(tail -2 <<<"$o" | tr '\n' ' ')" >&2; return 1; }
  n=$(inv KEY_BUYER2 count '[]' --read | grep -o 'RESULT="\?[0-9]*' | grep -o '[0-9]*$')
  [[ "$n" =~ ^[0-9]+$ ]] || { echo "STOP: could not read the deal number" >&2; return 1; }
  echo "$n"
}
U() { echo "[[\"u64\",\"$1\"]]"; }
M() { echo "[[\"u64\",\"$1\"],[\"u32\",0],[\"address\",\"$2\"]]"; }
R() { echo "[[\"u64\",\"$1\"],[\"address\",\"$2\"]]"; }

echo "######## A) bad create arguments are refused (simulation only)"
expect_refused "buyer is also the payee" 4 "$(inv KEY_BUYER2 create "$(create_args "$B" "$TOKEN" "[{\"addr\":\"$B\",\"bps\":10000}]" 0 "[\"$AMOUNT\"]" "$(dl)" 100)" --read)"
expect_refused "fee above the maximum (501 bps)" 2 "$(inv KEY_BUYER2 create "$(create_args "$B" "$TOKEN" "$PAYEES" 0 "[\"$AMOUNT\"]" "$(dl)" 501)" --read)"
expect_refused "deadline too soon" 3 "$(inv KEY_BUYER2 create "$(create_args "$B" "$TOKEN" "$PAYEES" 0 "[\"$AMOUNT\"]" "$(( $(date -u +%s) + 10 ))" 100)" --read)"
expect_refused "deadline too far (over 180 days)" 3 "$(inv KEY_BUYER2 create "$(create_args "$B" "$TOKEN" "$PAYEES" 0 "[\"$AMOUNT\"]" "$(( $(date -u +%s) + 16000000 ))" 100)" --read)"
expect_refused "a milestone of zero" 1 "$(inv KEY_BUYER2 create "$(create_args "$B" "$TOKEN" "$PAYEES" 0 "[\"0\"]" "$(dl)" 100)" --read)"
expect_refused "a token that is not listed" 18 "$(inv KEY_BUYER2 create "$(create_args "$B" "$DEAL" "$PAYEES" 0 "[\"$AMOUNT\"]" "$(dl)" 100)" --read)"
expect_refused "a price above the cap" 19 "$(inv KEY_BUYER2 create "$(create_args "$B" "$TOKEN" "$PAYEES" 0 "[\"1000000000000000\"]" "$(dl)" 100)" --read)"
expect_refused "shares that do not add up to 100%" 16 "$(inv KEY_BUYER2 create "$(create_args "$B" "$TOKEN" "[{\"addr\":\"$P\",\"bps\":5000}]" 0 "[\"$AMOUNT\"]" "$(dl)" 100)" --read)"
expect_refused "a deal that does not exist" 6 "$(inv KEY_BUYER2 get "$(U 999999)" --read)"

if [ "$STEP" = full ]; then
B0=$(st "$B"); P0=$(st "$P"); F0=$(st "$F"); echo "start: buyer $B0 | payee $P0 | fee $F0 (stroops of TREH)"

echo; echo "######## B) a deal that was never funded"
ID=$(newdeal) || exit 1; echo "deal $ID"
expect_refused "approve before the deposit" 7 "$(inv KEY_BUYER2 approve "$(M "$ID" "$B")" --read)"
expect_refused "release before the deposit" 7 "$(inv KEY_BUYER2 release "[[\"u64\",\"$ID\"],[\"u32\",0]]" --read)"
expect_ok "the buyer cancels it" "$(inv KEY_BUYER2 cancel "$(U "$ID")")"
expect_refused "cancel twice" 7 "$(inv KEY_BUYER2 cancel "$(U "$ID")" --read)"

echo; echo "######## C) a funded deal: strangers, early actions, then the payee returns the money"
ID=$(newdeal) || exit 1; echo "deal $ID"
expect_ok "the buyer deposits" "$(inv KEY_BUYER2 fund "$(U "$ID")")"
expect_refused "a stranger approves" 8 "$(inv KEY_ARB2 approve "$(M "$ID" "$A2")" --read)"
expect_refused "release with no approvals" 11 "$(inv KEY_BUYER2 release "[[\"u64\",\"$ID\"],[\"u32\",0]]" --read)"
expect_ok "the buyer approves" "$(inv KEY_BUYER2 approve "$(M "$ID" "$B")")"
expect_refused "release with the buyer's approval only" 11 "$(inv KEY_BUYER2 release "[[\"u64\",\"$ID\"],[\"u32\",0]]" --read)"
expect_refused "a stranger refunds" 8 "$(inv KEY_ARB2 refund "$(R "$ID" "$A2")" --read)"
expect_refused "the buyer refunds before the deadline" 10 "$(inv KEY_BUYER2 refund "$(R "$ID" "$B")" --read)"
expect_refused "a stranger opens a dispute" 8 "$(inv KEY_ARB2 dispute "$(R "$ID" "$A2")" --read)"
expect_refused "resolve while nobody disputed" 7 "$(inv2 resolve "[[\"u64\",\"$ID\"],[\"i128\",\"0\"],[\"vec:address\",\"@signers\"]]" --read)"
expect_ok "the payee returns everything to the buyer" "$(inv KEY_PAYEE refund "$(R "$ID" "$P")")"
expect_refused "release after the refund" 7 "$(inv KEY_BUYER2 release "[[\"u64\",\"$ID\"],[\"u32\",0]]" --read)"
[ "$(st "$B")" = "$B0" ] && ok "the buyer has every unit back" || bad "buyer balance $(st "$B") (expected $B0)"

echo; echo "######## D) a dispute decided by 2 of 3 arbiters (400000 back to the buyer, the rest to the payee side)"
ID=$(newdeal) || exit 1; echo "deal $ID"
expect_ok "the buyer deposits" "$(inv KEY_BUYER2 fund "$(U "$ID")")"
expect_ok "the buyer opens a dispute" "$(inv KEY_BUYER2 dispute "$(R "$ID" "$B")")"
expect_refused "approve during a dispute" 7 "$(inv KEY_BUYER2 approve "$(M "$ID" "$B")" --read)"
expect_refused "expire the dispute too early" 10 "$(inv KEY_ARB2 expire_dispute "$(U "$ID")" --read)"
expect_refused "resolve with one arbiter only" 12 "$(inv KEY_ARB2 resolve "[[\"u64\",\"$ID\"],[\"i128\",\"400000\"],[\"vec:address\",\"@signers\"]]" --read)"
expect_refused "resolve signed by an arbiter and the buyer" 12 "$(node scripts/arbiter-invoke.mjs "$DEAL" resolve "[[\"u64\",\"$ID\"],[\"i128\",\"400000\"],[\"vec:address\",\"@signers\"]]" --signers KEY_ARB2,KEY_BUYER2 --source KEY_ARB2 --read 2>&1)"
expect_refused "resolve with more than the frozen amount" 1 "$(inv2 resolve "[[\"u64\",\"$ID\"],[\"i128\",\"1000001\"],[\"vec:address\",\"@signers\"]]" --read)"
expect_ok "2 of 3 arbiters resolve" "$(inv2 resolve "[[\"u64\",\"$ID\"],[\"i128\",\"400000\"],[\"vec:address\",\"@signers\"]]")"
expect_refused "resolve again" 7 "$(inv2 resolve "[[\"u64\",\"$ID\"],[\"i128\",\"0\"],[\"vec:address\",\"@signers\"]]" --read)"
DB=$(( $(st "$B") - B0 )); DP=$(( $(st "$P") - P0 )); DF=$(( $(st "$F") - F0 ))
echo "changes: buyer $DB | payee $DP | fee $DF"
[ "$DB" = "-600000" ] && ok "the buyer paid 1000000 and got 400000 back" || bad "buyer change $DB (expected -600000)"
[ $((DP + DF)) = 600000 ] && ok "the payee side received exactly the remaining 600000 (nothing lost, nothing created)" || bad "payee+fee $((DP + DF)) (expected 600000)"
fi

echo; echo "======== passed: $PASS | failed: $FAILN"
[ "$FAILN" = 0 ]
