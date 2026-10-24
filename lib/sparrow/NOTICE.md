# Third-party notices for lib/sparrow

`sparrow_web_bg.wasm` and `sparrow_web.js` are built from [`wasm/sparrow-web`](../../wasm/sparrow-web) 
(see its README.md to rebuild). They contain the following open source software.

## sparrow
2D irregular strip packing (nesting) heuristic.  
Source: https://github.com/JeroenGar/sparrow (commit 1fe3e3146110c34d77510636defb737c7ce893c6)  
MIT License, Copyright (c) 2025 Jeroen Gardeyn, KU Leuven

## jagua-rs
Collision detection engine for 2D cutting and packing problems, used by sparrow. Included unmodified.  
Source: https://github.com/JeroenGar/jagua-rs (version 1.1.0, https://crates.io/crates/jagua-rs/1.1.0)  
Mozilla Public License 2.0 (MPL-2.0), https://mozilla.org/MPL/2.0/  
The source code for this component is available at the links above.

## sparrow studio
`wasm/sparrow-web/src/lib.rs` is adapted from sparrow studio's `web/wasm/src/lib.rs`.  
Source: https://github.com/JeroenGar/sparrow-studio  
MIT License, Copyright (c) 2026 Jeroen Gardeyn

## Other Rust crates
The remaining crates compiled in (listed in `wasm/sparrow-web/Cargo.lock`) are licensed under
MIT, Apache-2.0, MIT OR Apache-2.0, Unlicense OR MIT, or Zlib (slotmap). 
`cargo metadata` in `wasm/sparrow-web` lists the licence of each.

## MIT License (sparrow, sparrow studio)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
