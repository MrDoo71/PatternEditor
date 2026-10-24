#!/bin/sh
# Builds the sparrow nesting WebAssembly module into ../../lib/sparrow
# Requires Rust (https://rustup.rs) with the wasm32-unknown-unknown target, and wasm-pack (cargo install wasm-pack).
set -e
cd "$(dirname "$0")"
rustup target add wasm32-unknown-unknown
wasm-pack build --target web --release --out-dir ../../lib/sparrow --out-name sparrow_web --no-pack
rm -f ../../lib/sparrow/.gitignore # wasm-pack adds this; we commit the built files
