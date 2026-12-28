#!/usr/bin/env bash
# PERSONAL AI TEAM — STEP 05D-2 isolated staging helper.
# Default: local build only. No deployment, secrets, or public URL by default.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
BASE=f39d9d711d650181d7118a4960987a403685aa19
BRANCH=feature/worker-foundation
CONFIG=../wrangler.step05c2-staging.toml
CONFIG_SHA=9d786e1e8bfb23ea160b25413ed486ab287060eb
TARGET=personal-ai-team-step05c2-staging
W=(npx --yes wrangler@4.177.0)
export WRANGLER_SEND_METRICS=false
export CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false
stop() { printf "STOP: %s\n" "$*" >&2; exit 1; }
check() {
  local root
  root=$(git rev-parse --show-toplevel)
  [[ "$(git branch --show-current)" == "$BRANCH" ]] || stop "Wrong branch"
  git -C "$root" diff --quiet "$BASE" HEAD -- . ":(exclude)worker/passkey/d.sh" || stop "Source differs from reviewed commit"
  [[ -z "$(git status --porcelain --untracked-files=all)" ]] || stop "Working tree is not clean"
  [[ "$(git hash-object "$CONFIG")" == "$CONFIG_SHA" ]] || stop "Staging config differs from reviewed version"
  for key in CLOUDFLARE_API_TOKEN CF_API_TOKEN CLOUDFLARE_API_KEY CF_API_KEY CLOUDFLARE_EMAIL CF_EMAIL CLOUDFLARE_ACCOUNT_ID CF_ACCOUNT_ID; do
    [[ -z "${!key-}" ]] || stop "Unexpected Cloudflare environment setting: $key"
  done
  # Do not load credentials or other local environment overrides.
  local dir file
  shopt -s nullglob
  for dir in "$root" "$root/worker" "$root/worker/passkey"; do
    for file in "$dir"/.env "$dir"/.env.* "$dir"/.dev.vars "$dir"/.dev.vars.*; do
      [[ ! -e "$file" ]] || stop "Local environment file found; do not remove it"
    done
  done
  shopt -u nullglob
}
dry() {
  check
  printf "DRY RUN: %s (no upload)\n" "$TARGET"
  "${W[@]}" deploy --dry-run --config "$CONFIG"
  printf "\nDRY_RUN_OK\n"
}
[[ "$#" -le 1 ]] || stop "One action at a time"
case "${1:-check}" in
  check) dry ;;
  login)
    check
    "${W[@]}" login --device --browser=false --scopes account:read user:read workers_scripts:write
    ;;
  whoami)
    check
    "${W[@]}" whoami
    ;;
  deploy)
    dry
    "${W[@]}" whoami
    printf "\nTarget: %s\n" "$TARGET"
    printf "Verify Workers Free, correct account, and target DOES NOT EXIST in dashboard.\n"
    printf "If any check is uncertain, stop. This command uploads a real Worker.\n"
    read -r -p "Account ID from verified dashboard: " account
    [[ "$account" =~ ^[[:xdigit:]]{32}$ ]] || stop "Invalid account ID"
    read -r -p "Type YES only after checking all conditions: " answer
    [[ "$answer" == YES ]] || stop "Deployment not confirmed"
    check
    CLOUDFLARE_ACCOUNT_ID="$account" "${W[@]}" deploy --strict --config "$CONFIG"
    printf "\nDEPLOY_COMMAND_OK: verify dashboard routes before any next step.\n"
    ;;
  logout) "${W[@]}" logout ;;
  *) stop "Use check, login, whoami, deploy, or logout" ;;
esac
