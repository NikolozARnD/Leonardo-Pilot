#!/usr/bin/env bash
# deploy.sh — Leonardo deployment controller
#
# Two operating modes:
#   studio  — Client-authoritative mode. The browser UI drives topology edits
#             directly; the backend acts as a persistence and sync relay.
#   server  — Server-authoritative mode. All mutations go through the backend
#             API, which validates and applies changes before broadcasting.
#
# Usage:
#   ./deploy.sh              Deploy in studio mode (default)
#   ./deploy.sh --studio     Deploy in studio mode
#   ./deploy.sh --server     Deploy in server-authoritative mode
#   ./deploy.sh --status     Show current running mode without restarting
#   ./deploy.sh --stop       Stop all services
#   ./deploy.sh --restart    Restart with the mode already set in .env
set -euo pipefail

# ── Colours ───────────────────────────────────────────────────────────────
GREEN='\033[0;32m'
BLUE='\033[0;34m'
RED='\033[0;31m'
BOLD='\033[1m'
RESET='\033[0m'

# ── Helpers ───────────────────────────────────────────────────────────────
err()  { printf "${RED}ERROR: %s${RESET}\n" "$*" >&2; }
info() { printf "${BOLD}==>  %s${RESET}\n" "$*"; }

colour_for_mode() {
  case "$1" in
    studio) printf '%s' "$GREEN" ;;
    server) printf '%s' "$BLUE"  ;;
    *)      printf '%s' "$RESET" ;;
  esac
}

# Read LEONARDO_MODE from .env (defaults to "studio" if absent or file missing)
read_env_mode() {
  if [ -f .env ]; then
    val=$(grep -E '^LEONARDO_MODE=' .env | tail -1 | cut -d= -f2-)
    printf '%s' "${val:-studio}"
  else
    printf 'studio'
  fi
}

# Set LEONARDO_MODE in .env — only touches that one line
set_env_mode() {
  local mode="$1"
  if [ ! -f .env ]; then
    printf 'LEONARDO_MODE=%s\n' "$mode" > .env
    return
  fi
  if grep -qE '^LEONARDO_MODE=' .env; then
    # In-place edit compatible with both GNU and BSD/macOS sed
    sed -i.bak "s/^LEONARDO_MODE=.*/LEONARDO_MODE=${mode}/" .env && rm -f .env.bak
  else
    printf '\nLEONARDO_MODE=%s\n' "$mode" >> .env
  fi
}

# Query the running backend for its active mode
query_mode() {
  curl -sf --max-time 5 http://localhost:10001/api/mode 2>/dev/null || true
}

# Wait for backend to become healthy, then confirm the mode
confirm_mode() {
  local expected="$1"
  local retries=30
  local i=0

  info "Waiting for backend to become healthy..."
  while [ "$i" -lt "$retries" ]; do
    if curl -sf --max-time 2 http://localhost:10001/api/mode >/dev/null 2>&1; then
      break
    fi
    sleep 2
    i=$((i + 1))
  done

  local response
  response=$(query_mode)
  if [ -z "$response" ]; then
    err "Backend did not respond on http://localhost:10001/api/mode after 60 s"
    return 1
  fi

  local clr
  clr=$(colour_for_mode "$expected")
  printf "\n${BOLD}╔══════════════════════════════════════════════════╗${RESET}\n"
  printf "${BOLD}║            Leonardo Deploy Summary                ║${RESET}\n"
  printf "${BOLD}╠══════════════════════════════════════════════════╣${RESET}\n"
  printf "${BOLD}║${RESET}  Mode:           ${clr}%-31s${RESET}${BOLD}║${RESET}\n" "$expected"
  printf "${BOLD}║${RESET}  Frontend:       %-31s${BOLD}║${RESET}\n" "https://localhost:10201"
  printf "${BOLD}║${RESET}  Backend:        %-31s${BOLD}║${RESET}\n" "http://localhost:10001"
  printf "${BOLD}║${RESET}  API Mode:       %-31s${BOLD}║${RESET}\n" "http://localhost:10001/api/mode"
  printf "${BOLD}╚══════════════════════════════════════════════════╝${RESET}\n"
  printf "\n${clr}Confirmed mode from API: %s${RESET}\n" "$response"
}

# Print current mode reported by the running backend
do_status() {
  local response
  response=$(query_mode)
  if [ -z "$response" ]; then
    err "Could not reach backend at http://localhost:10001/api/mode"
    err "Are the services running?  Try:  ./deploy.sh --restart"
    exit 1
  fi

  local env_mode
  env_mode=$(read_env_mode)
  local clr
  clr=$(colour_for_mode "$env_mode")
  printf "${clr}Current mode (API): %s${RESET}\n" "$response"
  printf "${clr}Current mode (.env): %s${RESET}\n" "$env_mode"
}

# Stop all services
do_stop() {
  info "Stopping all Leonardo services..."
  docker compose down
  printf "${GREEN}All services stopped.${RESET}\n"
}

# Deploy (or redeploy) with the given mode
do_deploy() {
  local mode="$1"

  info "Setting LEONARDO_MODE=${mode} in .env"
  set_env_mode "$mode"

  info "Building and starting containers..."
  docker compose up --build -d

  confirm_mode "$mode"
}

# ── Main ──────────────────────────────────────────────────────────────────
case "${1:-}" in
  --server)
    do_deploy "server"
    ;;
  --status)
    do_status
    ;;
  --stop)
    do_stop
    ;;
  --restart)
    mode=$(read_env_mode)
    info "Restarting with current mode: ${mode}"
    do_stop
    do_deploy "$mode"
    ;;
  --studio|"")
    do_deploy "studio"
    ;;
  *)
    err "Unknown flag: $1"
    printf "Usage:\n"
    printf "  ./deploy.sh              Deploy in studio mode (default)\n"
    printf "  ./deploy.sh --studio     Deploy in studio mode\n"
    printf "  ./deploy.sh --server     Deploy in server-authoritative mode\n"
    printf "  ./deploy.sh --status     Show current running mode\n"
    printf "  ./deploy.sh --stop       Stop all services\n"
    printf "  ./deploy.sh --restart    Restart with current mode\n"
    exit 1
    ;;
esac
