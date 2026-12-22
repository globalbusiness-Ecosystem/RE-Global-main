#!/usr/bin/env bash
# Tries a newer stellar-cli NEXT TO the one you use, in an isolated folder, and tells you whether it is safe to move to it.
# It never changes your installed stellar, your PATH, your identities/keys, or any file of the project. It uses no key and sends nothing.
#
#   bash scripts/stellar-upgrade-check.sh <step> [--dry-run]
#   steps: plan | install | compare | all
#   plan:    prints what will happen and which versions are involved.
#   install: installs the new version into $WORK/cli (cargo install --root: nowhere else). Takes several minutes. Skipped if NEW_CLI is given.
#   compare: builds the deal contract with the old and the new CLI (separate build folders), compares the code and the contract interface,
#            and runs the same read-only calls against Pi Testnet with both, comparing the answers.
#   all:     install, then compare.
# Environment: NEW_VERSION (default 30.1.0), NEW_CLI=/path/to/stellar (use an existing new binary instead of installing),
#              OLD_CLI (default: the stellar on your PATH), WORK (default ~/stellar-upgrade-check), DEAL_CONTRACT, RPC_URL.
# --dry-run prints every command and runs nothing.
set -uo pipefail

NEW_VERSION=${NEW_VERSION:-30.1.0}
WORK=${WORK:-$HOME/stellar-upgrade-check}
OLD_CLI=${OLD_CLI:-$(command -v stellar || true)}
NEW_CLI=${NEW_CLI:-$WORK/cli/bin/stellar}
DEAL_CONTRACT=${DEAL_CONTRACT:-CAXT2LKOPSM3XJMSIQVABVHRQ4HTPRQH342IJWF44MD4WWNXZGYOVMK5}
PUBLIC_SOURCE=${PUBLIC_SOURCE:-GA5XD4MINYVVLGCNASLDIP2C23BD6UD4J5AOYX2C6JDAMTKYDYICOOQJ}   # a public address: used only to simulate read-only calls
RPC_URL=${RPC_URL:-https://rpc.testnet.minepi.com}
PASSPHRASE="Pi Testnet"

usage() { awk 'NR>1 && /^#/ { sub(/^# ?/, ""); print; next } NR>1 { exit }' "$0"; }
STEP=${1:-}; DRY=0; [ "${2:-}" = "--dry-run" ] && DRY=1
[ -n "$STEP" ] || { usage; exit 2; }
case "$STEP" in plan|install|compare|all) ;; *) usage; exit 2;; esac
[[ "$NEW_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "NEW_VERSION must look like 30.1.0"; exit 2; }
[ -d contracts/deal ] || { echo "run it from the project folder (contracts/deal not found)"; exit 2; }

say() { printf '\n== %s\n' "$*"; }
run() { if [ "$DRY" = 1 ]; then printf '+ %s\n' "$*"; else "$@"; fi; }
# Everything the new CLI does happens in its own config folder, so it can never see or touch your identities.
isolated() { STELLAR_CONFIG_HOME="$WORK/config" XDG_CONFIG_HOME="$WORK/config" "$@"; }

PROBLEMS=0; NOTES=0; UNVERIFIED=0
bad()  { printf '  [PROBLEM] %s\n' "$*"; PROBLEMS=$((PROBLEMS+1)); }
note() { printf '  [note]    %s\n' "$*"; NOTES=$((NOTES+1)); }
unv()  { printf '  [could not check] %s\n' "$*"; UNVERIFIED=$((UNVERIFIED+1)); }
good() { printf '  [ok]      %s\n' "$*"; }

before=$(git status --porcelain 2>/dev/null | sort | sha256sum | cut -d' ' -f1)

plan() {
  say "plan"
  echo "old CLI : ${OLD_CLI:-NOT FOUND} ($([ -n "$OLD_CLI" ] && "$OLD_CLI" --version 2>/dev/null | head -1))"
  echo "new CLI : $NEW_CLI (version $NEW_VERSION; installed into $WORK/cli only)"
  echo "work dir: $WORK (builds, config and reports live here)"
  echo "network : $RPC_URL ($PASSPHRASE), read-only calls on $DEAL_CONTRACT"
  echo "keys    : none are used; your identities are not read by the new CLI (it gets its own empty config)"
  [ -n "$OLD_CLI" ] || { echo "no stellar on PATH: set OLD_CLI=/path/to/stellar"; return 1; }
}

install_new() {
  say "install stellar-cli $NEW_VERSION into $WORK/cli"
  if [ -x "$NEW_CLI" ] && [ "$DRY" = 0 ]; then echo "already there: $("$NEW_CLI" --version | head -1)"; return 0; fi
  run mkdir -p "$WORK/cli" "$WORK/config"
  run cargo install --locked stellar-cli --version "$NEW_VERSION" --root "$WORK/cli" || { echo "install failed: nothing was changed outside $WORK"; return 1; }
}

wasm_of() { find "$1" -path '*release*' -name 're_deal.wasm' ! -path '*deps*' 2>/dev/null | head -1; }

build_with() { # name cli [isolated]
  local name=$1 cli=$2 iso=${3:-}
  local td="$WORK/target-$name"
  say "build re-deal with the $name CLI"
  if [ "$DRY" = 1 ]; then echo "+ CARGO_TARGET_DIR=$td $cli contract build --manifest-path contracts/Cargo.toml --package re-deal"; return 0; fi
  if [ -n "$iso" ]; then CARGO_TARGET_DIR=$td isolated "$cli" contract build --manifest-path contracts/Cargo.toml --package re-deal >"$WORK/build-$name.log" 2>&1
  else CARGO_TARGET_DIR=$td "$cli" contract build --manifest-path contracts/Cargo.toml --package re-deal >"$WORK/build-$name.log" 2>&1; fi
  local rc=$?
  [ $rc -eq 0 ] || { bad "$name build failed (see $WORK/build-$name.log)"; tail -n 8 "$WORK/build-$name.log"; return 1; }
  local w; w=$(wasm_of "$td"); [ -n "$w" ] || { bad "$name build produced no re_deal.wasm"; return 1; }
  cp "$w" "$WORK/deal-$name.wasm"; good "$name built: $(wc -c < "$WORK/deal-$name.wasm") bytes"
}

info_of() { # cli what file -> text
  local cli=$1 what=$2 f=$3
  isolated "$cli" contract info "$what" --wasm "$f" 2>/dev/null || isolated "$cli" contract inspect --wasm "$f" 2>/dev/null || true
}

compare_code() {
  say "compare the two builds"
  [ "$DRY" = 1 ] && { echo "+ sha256sum / size / interface / meta of both wasm files"; return 0; }
  local ho hn; ho=$(sha256sum "$WORK/deal-old.wasm" | cut -d' ' -f1); hn=$(sha256sum "$WORK/deal-new.wasm" | cut -d' ' -f1)
  echo "  old wasm sha256: $ho"; echo "  new wasm sha256: $hn"
  if [ "$ho" = "$hn" ]; then good "identical wasm: the upgrade does not change the contract at all"; return 0; fi
  note "the wasm files differ. That alone is not alarming: newer CLIs record their own version inside the file. The checks below say whether it is only that."
  info_of "$NEW_CLI" interface "$WORK/deal-old.wasm" >"$WORK/iface-old.txt"; info_of "$NEW_CLI" interface "$WORK/deal-new.wasm" >"$WORK/iface-new.txt"
  if [ ! -s "$WORK/iface-old.txt" ] || [ ! -s "$WORK/iface-new.txt" ]; then unv "could not read the contract interface with the new CLI; compare it by hand"
  elif diff -q "$WORK/iface-old.txt" "$WORK/iface-new.txt" >/dev/null; then good "same contract interface (functions, arguments, errors)"
  else bad "the contract interface differs: see 'diff $WORK/iface-old.txt $WORK/iface-new.txt'"; fi
  info_of "$NEW_CLI" meta "$WORK/deal-old.wasm" >"$WORK/meta-old.txt"; info_of "$NEW_CLI" meta "$WORK/deal-new.wasm" >"$WORK/meta-new.txt"
  if [ -s "$WORK/meta-old.txt" ] && ! diff -q "$WORK/meta-old.txt" "$WORK/meta-new.txt" >/dev/null; then
    echo "  meta differences (a changed cliver / rsver line is expected):"; diff "$WORK/meta-old.txt" "$WORK/meta-new.txt" | sed 's/^/    /' | head -n 12
  fi
  local so sn; so=$(wc -c < "$WORK/deal-old.wasm"); sn=$(wc -c < "$WORK/deal-new.wasm")
  local d=$(( sn > so ? sn - so : so - sn ))
  if [ $(( d * 100 )) -gt $(( so * 5 )) ]; then bad "the size changed by more than 5 percent ($so to $sn bytes)"; else good "size is close ($so to $sn bytes)"; fi
  note "a new wasm hash means it is a different file from the one audited and deployed: never replace a deployed contract with it without repeating the security lab and the audit"
}

sim() { # cli label args... -> prints the answer
  local cli=$1; shift
  isolated "$cli" contract invoke --id "$DEAL_CONTRACT" --source-account "$PUBLIC_SOURCE" --rpc-url "$RPC_URL" --network-passphrase "$PASSPHRASE" --send no -- "$@" 2>&1
}

compare_network() {
  say "the same read-only calls against Pi Testnet with both CLIs"
  [ "$DRY" = 1 ] && { echo "+ <cli> contract invoke --id $DEAL_CONTRACT --send no -- count    (old and new, answers compared)"; return 0; }
  local fn out_o out_n
  for fn in "count" "get --id 1"; do
    # shellcheck disable=SC2086
    out_o=$(sim "$OLD_CLI" $fn); out_n=$(sim "$NEW_CLI" $fn)
    if printf '%s\n%s' "$out_o" "$out_n" | grep -qi 'error'; then unv "'$fn': a CLI could not run the read-only call (old: $(printf '%s' "$out_o" | head -c 90 | tr '\n' ' ') | new: $(printf '%s' "$out_n" | head -c 90 | tr '\n' ' ')): check it by hand"
    elif [ "$out_o" = "$out_n" ]; then good "'$fn': same answer ($(printf '%s' "$out_o" | head -c 60 | tr '\n' ' '))"
    else bad "'$fn': the answers differ"; echo "    old: $(printf '%s' "$out_o" | head -c 200)"; echo "    new: $(printf '%s' "$out_n" | head -c 200)"; fi
  done
}

compare() {
  say "isolation check"
  if [ "$DRY" = 0 ]; then
    mkdir -p "$WORK/config"
    [ -x "$NEW_CLI" ] || { echo "new CLI not found at $NEW_CLI: run the install step first"; return 1; }
    local ids; ids=$(isolated "$NEW_CLI" keys ls 2>/dev/null | grep -c . || true)
    [ "${ids:-0}" -eq 0 ] || { echo "STOP: the isolated config lists identities, so it is not isolated"; return 1; }
    good "the new CLI sees no identities"
    echo "  new CLI: $("$NEW_CLI" --version | head -1)"
  fi
  build_with old "$OLD_CLI" iso; build_with new "$NEW_CLI" iso
  [ "$DRY" = 1 ] || { [ -s "$WORK/deal-old.wasm" ] && [ -s "$WORK/deal-new.wasm" ] && compare_code; }
  [ "$DRY" = 1 ] && compare_code
  compare_network
}

finish() {
  say "result"
  local after; after=$(git status --porcelain 2>/dev/null | sort | sha256sum | cut -d' ' -f1)
  [ "$before" = "$after" ] && good "no project file was changed" || bad "the project folder changed during the run (git status differs)"
  echo "  problems: $PROBLEMS, could not check: $UNVERIFIED, notes: $NOTES"
  if [ "$DRY" = 1 ]; then echo "  (dry run: nothing was executed)"
  elif [ "$PROBLEMS" -eq 0 ] && [ "$UNVERIFIED" -gt 0 ]; then echo "  VERDICT: INCONCLUSIVE. Nothing wrong was found, but $UNVERIFIED check(s) could not run (see [could not check] above). Do them by hand before deciding."
  elif [ "$PROBLEMS" -eq 0 ]; then echo "  VERDICT: no problem found with stellar-cli $NEW_VERSION for this project. You can move to it; keep the old one until one more full rehearsal (scripts/failure-tests.sh) passes with it."
  else echo "  VERDICT: do NOT upgrade yet. Read the [PROBLEM] lines above; the old CLI is untouched."; fi
  return "$PROBLEMS"
}

plan || exit 2
case "$STEP" in
  plan) ;;
  install) install_new || exit 1 ;;
  compare) compare || exit 1 ;;
  all) install_new || exit 1; compare || exit 1 ;;
esac
[ "$STEP" = plan ] || [ "$STEP" = install ] || finish
