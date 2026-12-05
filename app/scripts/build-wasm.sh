#!/usr/bin/env bash
# 마크업 해석기(Rust)를 에디터용 WASM으로: app/src/wasm/
set -euo pipefail
cd "$(dirname "$0")/../.."
cargo build -p geulbang-markup-wasm --target wasm32-unknown-unknown --release
wasm-bindgen --target web --out-dir app/src/wasm target/wasm32-unknown-unknown/release/geulbang_markup_wasm.wasm
