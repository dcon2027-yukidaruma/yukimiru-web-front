#!/usr/bin/env bash
set -euo pipefail

# All CI jobs use ubuntu-latest (x86_64). Keep this release aligned with Cargo.toml.
version=0.2.105
asset="wasm-bindgen-$version-x86_64-unknown-linux-musl"
sha256=b391448c4926ac4b11425a6752484d85164e72489d97804461d5e868c643b88a
download_dir=$(mktemp -d)
trap 'rm -rf "$download_dir"' EXIT

curl --fail --silent --show-error --location --retry 3 \
  "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/$version/$asset.tar.gz" \
  --output "$download_dir/$asset.tar.gz"
printf '%s  %s\n' "$sha256" "$download_dir/$asset.tar.gz" | sha256sum --check
tar -xzf "$download_dir/$asset.tar.gz" -C "$download_dir" "$asset/wasm-bindgen"

cargo_bin="${CARGO_HOME:-$HOME/.cargo}/bin"
mkdir -p "$cargo_bin"
install -m 0755 "$download_dir/$asset/wasm-bindgen" "$cargo_bin/wasm-bindgen"
"$cargo_bin/wasm-bindgen" --version
