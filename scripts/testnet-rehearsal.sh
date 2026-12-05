#!/usr/bin/env bash
# Rehearsal of the deal contract (v2) on Pi TESTNET, run from your own computer. It never touches the live network and never prints a key:
# the stellar CLI reads the keys from your saved identities (stellar keys). Read docs/CONTRACT-DEAL-V2.md first.
#
#   bash scripts/testnet-rehearsal.sh <step> [--dry-run]
#   steps: build | deploy | token | trust | queue | apply | deal | status
#   order: build -> deploy -> token -> trust -> queue -> (wait 48 hours) -> apply -> deal
#
# The rehearsal uses ONE arbiter (your deployer identity, threshold 1) so a single signature is enough. The real contract uses
# several arbiters; signing with several keys needs the multi-signature flow and is rehearsed separately.
# Identities (stellar keys generate NAME --network pi-testnet --fund): DEPLOYER (also buyer and arbiter), PAYEE, FEETO.
# --dry-run prints every command and runs nothing.
set -euo pipefail

NET=pi-testnet
RPC=https://rpc.testnet.minepi.com
PASS="Pi Testnet"
DEPLOYER=${DEPLOYER:-deployer}
PAYEE=${PAYEE:-payee}
FEETO=${FEETO:-feeto}
PER_DEAL=${PER_DEAL:-100000000}
TOTAL=${TOTAL:-1000000000}
WASM=contracts/target/wasm32v1-none/release/re_deal.wasm
STATE=.rehearsal/state.env
# Pi Testnet refuses the CLI default fee (TxInsufficientFee). Read the current fee, then:  INCLUSION_FEE=<stroops> bash scripts/testnet-rehearsal.sh <step>
FEE=()
[ -n "${INCLUSION_FEE:-}" ] && { [[ "$INCLUSION_FEE" =~ ^[1-9][0-9]{2,9}$ ]] || { echo "INCLUSION_FEE must be a whole number of stroops"; exit 2; }; FEE=(--inclusion-fee "$INCLUSION_FEE"); }

STEP=${1:-}
DRY=0
[ "${2:-}" = "--dry-run" ] && DRY=1

say() { printf '\n== %s\n' "$*"; }
run() { if [ "$DRY" = 1 ]; then printf '+ %s\n' "$*"; else "$@"; fi; }
addr() { if [ "$DRY" = 1 ]; then printf '<%s-address>' "$1"; else stellar keys address "$1"; fi; }
load() { [ -f "$STATE" ] && . "$STATE" || true; }
save() { mkdir -p .rehearsal; touch "$STATE"; grep -v "^$1=" "$STATE" > "$STATE.tmp" || true; printf '%s=%s\n' "$1" "$2" >> "$STATE.tmp"; mv "$STATE.tmp" "$STATE"; }
need() { local v="${!1:-}"; if [ -z "$v" ]; then if [ "$DRY" = 1 ]; then printf -v "$1" '%s' "<$1>"; else echo "missing $1: run the earlier step first"; exit 1; fi; fi; }
inv() { local id=$1; shift; run stellar contract invoke --id "$id" --source "${SRC:-$DEPLOYER}" --network "$NET" ${FEE[@]+"${FEE[@]}"} -- "$@"; }

load
case "$STEP" in
  build)
    say "tests and build"
    run bash -c 'cd contracts && cargo test --locked'
    run stellar contract build --manifest-path contracts/deal/Cargo.toml
    ;;
  deploy)
    say "network and deploy"
    run stellar network add "$NET" --rpc-url "$RPC" --network-passphrase "$PASS"
    ARB=$(addr "$DEPLOYER")
    if [ "$DRY" = 1 ]; then echo "+ stellar contract deploy --wasm $WASM --source $DEPLOYER --network $NET ${FEE[*]:-} -- --arbiters '[\"$ARB\"]' --threshold 1"; else
      ID=$(stellar contract deploy --wasm "$WASM" --source "$DEPLOYER" --network "$NET" ${FEE[@]+"${FEE[@]}"} -- --arbiters "[\"$ARB\"]" --threshold 1)
      save DEAL_ID "$ID"; echo "deal contract: $ID"
    fi
    ;;
  token)
    say "a test token (a Stellar asset contract issued by the deployer)"
    ASSET="TREH:$(addr "$DEPLOYER")"
    if [ "$DRY" = 1 ]; then echo "+ stellar contract asset deploy --asset $ASSET --source $DEPLOYER --network $NET ${FEE[*]:-}"; else
      TID=$(stellar contract asset deploy --asset "$ASSET" --source "$DEPLOYER" --network "$NET" ${FEE[@]+"${FEE[@]}"})
      save TOKEN_ID "$TID"; echo "token contract: $TID"
    fi
    ;;
  trust)
    say "trustlines: the payee and the fee address must be able to hold the test token"
    for who in "$PAYEE" "$FEETO"; do
      run stellar tx new change-trust --source "$who" --line "TREH:$(addr "$DEPLOYER")" --network "$NET" ${FEE[@]+"${FEE[@]}"}
    done
    ;;
  queue)
    say "list the token (it waits 48 hours)"
    need DEAL_ID; need TOKEN_ID
    inv "$DEAL_ID" queue_token --token "$TOKEN_ID" --per_deal "$PER_DEAL" --total "$TOTAL" --signers "[\"$(addr "$DEPLOYER")\"]"
    echo "wait 48 hours, then run: bash scripts/testnet-rehearsal.sh apply"
    ;;
  apply)
    say "apply the token listing"
    need DEAL_ID; need TOKEN_ID
    inv "$DEAL_ID" apply_token --token "$TOKEN_ID"
    ;;
  deal)
    say "one full deal: create, fund, approve twice, release"
    need DEAL_ID; need TOKEN_ID
    BUYER=$(addr "$DEPLOYER"); P=$(addr "$PAYEE"); F=$(addr "$FEETO")
    DEADLINE=$(( $(date -u +%s) + 3600 ))
    inv "$DEAL_ID" create --buyer "$BUYER" --token "$TOKEN_ID" --payees "[{\"addr\":\"$P\",\"bps\":10000}]" --remainder 0 --milestones '["1000000"]' --deadline "$DEADLINE" --fee_bps 100 --fee_to "$F"
    inv "$DEAL_ID" fund --id 1
    inv "$DEAL_ID" approve --id 1 --milestone 0 --who "$BUYER"
    SRC=$PAYEE inv "$DEAL_ID" approve --id 1 --milestone 0 --who "$P"
    inv "$DEAL_ID" release --id 1 --milestone 0
    inv "$DEAL_ID" get --id 1
    inv "$DEAL_ID" locked --token "$TOKEN_ID"
    echo "expected: the deal is Completed, locked is 0, the payee got 990000 and the fee address 10000"
    ;;
  status)
    need DEAL_ID
    inv "$DEAL_ID" count
    inv "$DEAL_ID" arbiters
    inv "$DEAL_ID" paused
    ;;
  *)
    sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
