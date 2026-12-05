#!/usr/bin/env bash
# The reliable way to run the deal rehearsal on Pi TESTNET (the stellar CLI times out on Pi's RPC). Keys come from your own `stellar keys`
# identities and are passed to node through the environment only: never printed, never written. State: .rehearsal/state.env
#   bash scripts/pi-rehearsal.sh <queue|apply|deal|status|show> [--dry-run]
# Steps: queue (list the token, waits 48 hours) -> apply (after 48 hours) -> deal (create, fund, approve x2, release, then read the result)
set -euo pipefail
STEP=${1:-}
DRY=0; [ "${2:-}" = "--dry-run" ] && DRY=1
PER_DEAL=${PER_DEAL:-100000000}; TOTAL=${TOTAL:-1000000000}
STATE=.rehearsal/state.env
[ -f "$STATE" ] && . "$STATE"
: "${DEAL_ID:?run the deploy first}"; : "${TOKEN_ID:?run the token step first}"
secret() { stellar keys secret "$1" 2>/dev/null || stellar keys show "$1" 2>/dev/null; }
addr() { stellar keys address "$1"; }
# call <identity> <function> <args json> [--read]   (the identity signs and pays)
call() {
  local who=$1 fn=$2 args=$3; shift 3
  local up; up=$(echo "$who" | tr 'a-z' 'A-Z')
  local sec flag=()
  if [ "$DRY" = 1 ]; then sec=$(node -p "require('@stellar/stellar-sdk').Keypair.random().secret()"); flag=(--dry-run); else sec=$(secret "$who"); fi
  echo "== $fn as $who"
  env "KEY_$up=$sec" node scripts/arbiter-invoke.mjs "$DEAL_ID" "$fn" "$args" --signers "KEY_$up" --source "KEY_$up" ${flag[@]+"${flag[@]}"} "$@"
}
case "$STEP" in
  queue) call deployer queue_token "[[\"address\",\"$TOKEN_ID\"],[\"i128\",\"$PER_DEAL\"],[\"i128\",\"$TOTAL\"],[\"vec:address\",\"@signers\"]]"
         echo "wait 48 hours, then: bash scripts/pi-rehearsal.sh apply" ;;
  apply) call deployer apply_token "[[\"address\",\"$TOKEN_ID\"]]" ;;
  deal)
    B=$(addr deployer); P=$(addr payee); F=$(addr feeto)
    DEADLINE=$(( $(date -u +%s) + 3600 ))
    call deployer create "[[\"address\",\"$B\"],[\"address\",\"$TOKEN_ID\"],[\"vec:payee\",[{\"addr\":\"$P\",\"bps\":10000}]],[\"u32\",0],[\"vec:i128\",[\"1000000\"]],[\"u64\",\"$DEADLINE\"],[\"u32\",100],[\"address\",\"$F\"]]"
    call deployer fund '[["u64","1"]]'
    call deployer approve "[[\"u64\",\"1\"],[\"u32\",0],[\"address\",\"$B\"]]"
    call payee approve "[[\"u64\",\"1\"],[\"u32\",0],[\"address\",\"$P\"]]"
    call deployer release '[["u64","1"],["u32",0]]'
    call deployer get '[["u64","1"]]' --read
    call deployer locked "[[\"address\",\"$TOKEN_ID\"]]" --read
    echo "expected: the deal is Completed, locked is 0, the payee got 990000 and the fee address 10000" ;;
  status)
    call deployer count '[]' --read
    call deployer threshold '[]' --read
    call deployer token_info "[[\"address\",\"$TOKEN_ID\"]]" --read
    call deployer queued_token "[[\"address\",\"$TOKEN_ID\"]]" --read ;;
  *) sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
