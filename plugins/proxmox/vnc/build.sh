#!/bin/sh
# Builds the VNC client into ../vnc.wasm, the WebAssembly module the
# plugin loads (swarm.wasm): Go's own toolchain, no other.
set -eu
cd "$(dirname "$0")"
GOOS=wasip1 GOARCH=wasm go build -buildmode=c-shared -trimpath -ldflags="-s -w" -o ../vnc.wasm .
