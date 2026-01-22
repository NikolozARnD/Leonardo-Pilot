#!/bin/sh
set -eu

CERT_PATH="/out/leonardo.crt"
KEY_PATH="/out/leonardo.key"

if [ "${REGEN_CERTS:-false}" = "true" ]; then
  echo "[cert-init] REGEN_CERTS=true set; regenerating certificates."
elif [ -f "$CERT_PATH" ] && [ -f "$KEY_PATH" ]; then
  echo "[cert-init] Existing certificates found at $CERT_PATH and $KEY_PATH; skipping generation."
  exit 0
else
  echo "[cert-init] Certificates missing; generating new ones."
fi

mkdir -p /out

mkcert \
  -cert-file "$CERT_PATH" \
  -key-file "$KEY_PATH" \
  10.49.10.200 \
  localhost \
  127.0.0.1 \
  ::1

echo "[cert-init] Generated certificate: $CERT_PATH"
echo "[cert-init] Generated key: $KEY_PATH"
