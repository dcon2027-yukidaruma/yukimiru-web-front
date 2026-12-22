#!/usr/bin/env bash
set -euo pipefail

# Read main again before switching, as it can advance during the upload.
if ! main_sha=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha) ||
    [[ ! "$main_sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::Cannot verify the current main SHA. Stopping $1 for $GITHUB_SHA." >&2
  exit 1
fi
unset GH_TOKEN
if [[ "$GITHUB_SHA" != "$main_sha" ]]; then
  echo "::error::Stopping $1 for $GITHUB_SHA because main is now $main_sha." >&2
  exit 1
fi

case "$1" in
  upload)
    endpoint="https://${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com"
    aws s3 sync out/_next/static/ s3://yukimiru-web-front/assets/_next/static/ --endpoint-url "$endpoint" --no-progress
    ;;
  switch)
    device_id=${NEXT_PUBLIC_DEVICE_ID:-roof-01}
    [[ "$device_id" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || exit 64
    edge_enabled=false
    if [[ "${NEXT_PUBLIC_EDGE_API_URL:-}" == "https://yukimiru.iy0306.com" ]]; then
      edge_enabled=true
    fi
    npx wrangler deploy --var "EDGE_DEVICE_ID:$device_id" --var "EDGE_ENABLED:$edge_enabled"
    ;;
  *)
    echo "Usage: $0 upload|switch" >&2
    exit 2
    ;;
esac
