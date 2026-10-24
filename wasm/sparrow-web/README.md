# sparrow-web

A small WebAssembly wrapper around [sparrow](https://github.com/JeroenGar/sparrow), the 2D irregular strip 
packing (nesting) heuristic, so that pattern pieces can be nested in the browser.

The built output is committed in `lib/sparrow`, so you only need Rust to change or update it.

## Build

    ./build.sh

Needs Rust (https://rustup.rs) and wasm-pack (`cargo install wasm-pack`). This is a single threaded build 
using stable Rust; threads would need nightly Rust and cross-origin isolation headers on the web pages.

## API

`run(instanceJson, seconds, seed, callback)` - see `src/lib.rs`. It blocks until finished, so call it from a 
Web Worker (`lib/sparrow/nest.worker.js`) and terminate the worker to stop early.

`instanceJson` is a jagua-rs 1.x strip packing instance; the strip height is the material/roll width. See
https://github.com/JeroenGar/jagua-rs/blob/main/docs/releases/1.0.0.md for the format.

## Updating sparrow

Change the `rev` in Cargo.toml, make `jagua-rs` match the version sparrow's Cargo.toml requires, rebuild, 
and update the versions in `lib/sparrow/NOTICE.md`.
