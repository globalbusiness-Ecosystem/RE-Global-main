#!/usr/bin/env bash
# Pi TESTNET rehearsal: the buyer is NOT the token issuer (in deal #4 the buyer was the deployer, who issues TREH).
# A fresh local identity holds real TREH, pays a deal, both sides approve, the funds are released. Nothing is printed except public addresses and balances.
#
#   bash scripts/buyer-test-deal.sh <step> [--dry-run]
#   steps: prepare | deal | check
#   prepare: creates the identity BUYER_NAME (default buyer2) if missing, creates its account, adds the TREH trustline, sends it TREH from the deployer.
#   deal:    create + fund + approve (buyer) + approve (payee) + release, with the buyer paying from its own TREH. Payee = identity PAYEE, fee goes to FEETO.
#   check:   prints TREH balances of the buyer, the payee and the fee address.
# --dry-run prints every command and runs nothing. It stops at the first failure.
set -euo pipefail

NET=pi-testnet
DEPLOYER=${DEPLOYER:-deployer}
BUYER_NAME=${BUYER_NAME:-buyer2}
PAYEE=${PAYEE:-payee}
FEETO=${FEETO:-feeto}
DEAL_CONTRACT=${DEAL_CONTRACT:-CAXT2LKOPSM3XJMSIQVABVHRQ4HTPRQH342IJWF44MD4WWNXZGYOVMK5}
TOKEN_ID=${TOKEN_ID:-CBZCWZGZRX36OQXWL3QCH5XOON5EY5PPWEGMXINESZ37BXRLZK5WVC4D}
ISSUER=${ISSUER:-GA5XD4MINYVVLGCNASLDIP2C23BD6UD4J5AOYX2C6JDAMTKYDYICOOQJ}
HORIZON=${HORIZON:-https://api.testnet.minepi.com}
START_BALANCE=${START_BALANCE:-50000000}
GIVE=${GIVE:-5000000}      # TREH sent to the buyer, in stroops (0.5 TREH)
AMOUNT=${AMOUNT:-1000000}  # the deal price, in stroops (0.1 TREH)
FEE=(--inclusion-fee "${INCLUSION_FEE:-1000000}")

usage() { awk 'NR>1 && /^#/ { sub(/^# ?/, ""); print; next } NR>1 { exit }' "$0"; }
STEP=${1:-}; DRY=0; [ "${2:-}" = "--dry-run" ] && DRY=1
[ -n "$STEP" ] || { usage; exit 2; }
for v in START_BALANCE GIVE AMOUNT; do [[ "${!v}" =~ ^[1-9][0-9]{0,15}$ ]] || { echo "$v must be a whole number"; exit 2; }; done

say() { printf '\n== %s\n' "$*"; }
run() { if [ "$DRY" = 1 ]; then printf '+ %s\n' "$*"; else "$@"; fi; }
addr() { if [ "$DRY" = 1 ]; then printf '<%s-address>' "$1"; else stellar keys address "$1"; fi; }
inv() { local src=$1; shift; run stellar contract invoke --id "$DEAL_CONTRACT" --source "$src" --network "$NET" "${FEE[@]}" -- "$@"; }
treh() { curl -fsS "$HORIZON/accounts/$1" | python3 -c 'import sys,json
d=json.load(sys.stdin)
b=[x["balance"] for x in d["balances"] if x.get("asset_code")=="TREH" and x.get("asset_issuer")=="'"$ISSUER"'"]
print(b[0] if b else "NO-TRUSTLINE")'; }

case "$STEP" in
  prepare)
    if [ "$DRY" = 0 ] && stellar keys address "$BUYER_NAME" >/dev/null 2>&1; then say "identity $BUYER_NAME already exists, reusing it"
    else say "creating the local identity $BUYER_NAME"; run stellar keys generate "$BUYER_NAME"; fi
    B=$(addr "$BUYER_NAME"); echo "buyer address: $B"
    say "creating the account (paid by $DEPLOYER)"
    if [ "$DRY" = 0 ] && curl -fsS "$HORIZON/accounts/$B" >/dev/null 2>&1; then echo "account exists already"
    else run stellar tx new create-account --source "$DEPLOYER" --destination "$B" --starting-balance "$START_BALANCE" --network "$NET" "${FEE[@]}"; fi
    say "TREH trustline for the buyer"
    run stellar tx new change-trust --source "$BUYER_NAME" --line "TREH:$ISSUER" --network "$NET" "${FEE[@]}"
    say "sending $GIVE stroops of TREH from $DEPLOYER"
    run stellar tx new payment --source "$DEPLOYER" --destination "$B" --asset "TREH:$ISSUER" --amount "$GIVE" --network "$NET" "${FEE[@]}"
    [ "$DRY" = 1 ] || echo "buyer TREH: $(treh "$B")"
    ;;
  deal)
    B=$(addr "$BUYER_NAME"); P=$(addr "$PAYEE"); F=$(addr "$FEETO")
    if [ "$DRY" = 0 ]; then
      for w in "$B" "$P" "$F"; do
        [ "$(treh "$w")" != "NO-TRUSTLINE" ] || { echo "STOP: $w has no TREH trustline (release would fail with error 13)"; exit 1; }
      done
      echo "before: buyer $(treh "$B") | payee $(treh "$P") | fee $(treh "$F")"
    fi
    DEADLINE=$(( $(date -u +%s) + 86400 ))
    say "create (buyer $BUYER_NAME, payee $PAYEE gets 100%)"
    if [ "$DRY" = 1 ]; then
      inv "$BUYER_NAME" create --buyer "$B" --token "$TOKEN_ID" --payees "[{\"addr\":\"$P\",\"bps\":10000}]" --remainder 0 --milestones "[\"$AMOUNT\"]" --deadline "$DEADLINE" --fee_bps 100 --fee_to "$F"
      echo "+ then: fund, approve as buyer, approve as payee, release"; exit 0
    fi
    OUT=$(stellar contract invoke --id "$DEAL_CONTRACT" --source "$BUYER_NAME" --network "$NET" "${FEE[@]}" -- create --buyer "$B" --token "$TOKEN_ID" --payees "[{\"addr\":\"$P\",\"bps\":10000}]" --remainder 0 --milestones "[\"$AMOUNT\"]" --deadline "$DEADLINE" --fee_bps 100 --fee_to "$F" | tail -1)
    ID=$(printf '%s' "$OUT" | tr -d '"[:space:]')
    [[ "$ID" =~ ^[1-9][0-9]{0,9}$ ]] || { echo "could not read the deal number from: $OUT"; exit 1; }
    echo "deal number: $ID"
    inv "$BUYER_NAME" fund --id "$ID"
    inv "$BUYER_NAME" approve --id "$ID" --milestone 0 --who "$B"
    inv "$PAYEE" approve --id "$ID" --milestone 0 --who "$P"
    inv "$BUYER_NAME" release --id "$ID" --milestone 0
    echo "after:  buyer $(treh "$B") | payee $(treh "$P") | fee $(treh "$F")"
    echo "expected: buyer -0.1, payee +0.099, fee +0.001"
    ;;
  check)
    for n in "$BUYER_NAME" "$PAYEE" "$FEETO"; do w=$(stellar keys address "$n"); echo "$n $w TREH $(treh "$w")"; done
    ;;
  *) usage; exit 2;;
esac
