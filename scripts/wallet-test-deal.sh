#!/usr/bin/env bash
# Gets a browser wallet (Freighter) ready for a real signing test on Pi TESTNET, from your own computer. It never touches the live network and never prints a key:
# the stellar CLI reads the keys from your saved identities (stellar keys). The wallet's own key stays in the wallet.
#
#   bash scripts/wallet-test-deal.sh <step> <WALLET_ADDRESS> [--dry-run]
#   steps: fund | deal
#   fund: creates the wallet's account on the testnet (paid by your deployer identity) so it can pay fees.
#   deal: a new deal on the deal contract where the wallet is the lead payee: your deployer identity is the buyer, creates it, funds it and approves it as the buyer.
#         The wallet then has one thing to do: approve as the lead payee, from the "Deal journey" card in the admin, with the one-touch button.
# Before the release step the wallet must be able to hold the test token (add TREH from the deployer as a token in Freighter), or the release is refused (error 13).
# --dry-run prints every command and runs nothing.
set -euo pipefail

NET=pi-testnet
DEPLOYER=${DEPLOYER:-deployer}
FEETO=${FEETO:-feeto}
DEAL_CONTRACT=${DEAL_CONTRACT:-CAXT2LKOPSM3XJMSIQVABVHRQ4HTPRQH342IJWF44MD4WWNXZGYOVMK5}
TOKEN_ID=${TOKEN_ID:-CBZCWZGZRX36OQXWL3QCH5XOON5EY5PPWEGMXINESZ37BXRLZK5WVC4D}
START_BALANCE=${START_BALANCE:-50000000}
AMOUNT=${AMOUNT:-1000000}
# Pi Testnet refuses the CLI default fee. The other scripts use the same value.
FEE=(--inclusion-fee "${INCLUSION_FEE:-1000000}")

usage() { awk 'NR>1 && /^#/ { sub(/^# ?/, ""); print; next } NR>1 { exit }' "$0"; }

STEP=${1:-}
WALLET=${2:-}
DRY=0
[ "${3:-}" = "--dry-run" ] && DRY=1

if [ -z "$STEP" ] || ! [[ "$WALLET" =~ ^G[A-Z2-7]{55}$ ]]; then usage; exit 2; fi
[[ "$AMOUNT" =~ ^[1-9][0-9]{0,15}$ ]] || { echo "AMOUNT must be a whole number"; exit 2; }
[[ "$START_BALANCE" =~ ^[1-9][0-9]{0,15}$ ]] || { echo "START_BALANCE must be a whole number"; exit 2; }

say() { printf '\n== %s\n' "$*"; }
run() { if [ "$DRY" = 1 ]; then printf '+ %s\n' "$*"; else "$@"; fi; }
addr() { if [ "$DRY" = 1 ]; then printf '<%s-address>' "$1"; else stellar keys address "$1"; fi; }
inv() { run stellar contract invoke --id "$DEAL_CONTRACT" --source "$DEPLOYER" --network "$NET" "${FEE[@]}" -- "$@"; }

case "$STEP" in
  fund)
    say "creating the wallet's account on the testnet (starting balance $START_BALANCE stroops)"
    run stellar tx new create-account --source "$DEPLOYER" --destination "$WALLET" --starting-balance "$START_BALANCE" --network "$NET" "${FEE[@]}"
    ;;
  deal)
    say "a new deal: the buyer is $DEPLOYER, the lead payee is the wallet"
    BUYER=$(addr "$DEPLOYER"); F=$(addr "$FEETO")
    DEADLINE=$(( $(date -u +%s) + 86400 ))
    if [ "$DRY" = 1 ]; then
      inv create --buyer "$BUYER" --token "$TOKEN_ID" --payees "[{\"addr\":\"$WALLET\",\"bps\":10000}]" --remainder 0 --milestones "[\"$AMOUNT\"]" --deadline "$DEADLINE" --fee_bps 100 --fee_to "$F"
      echo "+ then: fund --id <the new deal number>, then approve as the buyer"
      exit 0
    fi
    OUT=$(stellar contract invoke --id "$DEAL_CONTRACT" --source "$DEPLOYER" --network "$NET" "${FEE[@]}" -- create --buyer "$BUYER" --token "$TOKEN_ID" --payees "[{\"addr\":\"$WALLET\",\"bps\":10000}]" --remainder 0 --milestones "[\"$AMOUNT\"]" --deadline "$DEADLINE" --fee_bps 100 --fee_to "$F" | tail -1)
    ID=$(printf '%s' "$OUT" | tr -d '"[:space:]')
    [[ "$ID" =~ ^[1-9][0-9]{0,9}$ ]] || { echo "could not read the new deal number from: $OUT"; exit 1; }
    echo "new deal number: $ID"
    inv fund --id "$ID"
    inv approve --id "$ID" --milestone 0 --who "$BUYER"
    echo
    echo "done. Open the admin, connect the wallet, pick deal #$ID in the Deal journey card: the lead payee approval is waiting for your wallet."
    ;;
  *)
    usage
    exit 2
    ;;
esac
