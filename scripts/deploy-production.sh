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
    aws s3 sync out/ "s3://yukimiru-web-front/releases/${GITHUB_SHA}/" --exclude '_next/static/*' --exclude 'wasm/roof_renderer.wasm' --endpoint-url "$endpoint" --no-progress
    aws s3 cp out/wasm/roof_renderer.wasm "s3://yukimiru-web-front/releases/${GITHUB_SHA}/wasm/roof_renderer.wasm" --content-type application/wasm --endpoint-url "$endpoint" --no-progress
    ;;
  switch)
    npx wrangler deploy --var "RELEASE:releases/${GITHUB_SHA}"
    ;;
  *)
    echo "Usage: $0 upload|switch" >&2
    exit 2
    ;;
esac
