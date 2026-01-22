#!/usr/bin/env bash
set -euo pipefail

if ! command -v mkcert >/dev/null 2>&1; then
  cat <<'MSG' >&2
mkcert is not installed.

Install it first:
  macOS (Homebrew): brew install mkcert nss
  Ubuntu/Debian:    sudo apt-get install -y mkcert
  Fedora:           sudo dnf install -y mkcert
  Windows (Chocolatey): choco install mkcert

Then rerun this script.
MSG
  exit 1
fi

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cert_dir="${script_dir}/../certs"
mkdir -p "${cert_dir}"

mkcert -install

temp_dir=$(mktemp -d)
cleanup() {
  rm -rf "${temp_dir}"
}
trap cleanup EXIT

mkcert \
  -cert-file "${temp_dir}/leonardo.pem" \
  -key-file "${temp_dir}/leonardo-key.pem" \
  10.49.10.200 \
  localhost \
  127.0.0.1 \
  ::1 \
  leonardo.local

mv -f "${temp_dir}/leonardo.pem" "${cert_dir}/leonardo.crt"
mv -f "${temp_dir}/leonardo-key.pem" "${cert_dir}/leonardo.key"

chmod 644 "${cert_dir}/leonardo.crt"
chmod 600 "${cert_dir}/leonardo.key"

cat <<'INSTRUCTIONS'
Local HTTPS certs generated.

Next steps:
  1) Restart the frontend container (e.g. docker compose up -d --build frontend)
  2) Open https://10.49.10.200:10201
  3) If you still see a certificate warning, verify mkcert's CA is trusted on this machine.
INSTRUCTIONS
