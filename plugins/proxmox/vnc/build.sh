#!/usr/bin/env bash
# Builds the VNC module, ../vnc.wasm, from this folder: Go, for WASI, as a
# reactor. Its toolchain is pinned, so the bytes are the same wherever
# it's built.
#
#   ./build.sh            builds ../vnc.wasm
#   ./build.sh --check    runs its tests, and says whether ../vnc.wasm is
#                         what this builds
set -euo pipefail
cd "$(dirname "$0")"
out=../vnc.wasm
if [ "${1:-}" = "--check" ]; then
	GOTOOLCHAIN=go1.27.1 go test -count 1 .
	out=$(mktemp)
	trap 'rm -f "$out"' EXIT
fi
GOTOOLCHAIN=go1.27.1 GOOS=wasip1 GOARCH=wasm CGO_ENABLED=0 go build -buildmode=c-shared -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o "$out" .
if [ "${1:-}" = "--check" ]; then
	cmp -s "$out" ../vnc.wasm || { echo "proxmox: vnc.wasm isn't what vnc/ builds: run vnc/build.sh and commit it"; exit 1; }
fi
