#!/bin/sh
# Rebuild the WebAssembly DSP kernel (requires Zig >= 0.14).
set -e
cd "$(dirname "$0")"
zig build-exe dsp.zig -target wasm32-freestanding -mcpu=generic+simd128 -fno-entry -rdynamic -O ReleaseFast -fstrip -femit-bin=../js/sonvalt-dsp.wasm
ls -l ../js/sonvalt-dsp.wasm
