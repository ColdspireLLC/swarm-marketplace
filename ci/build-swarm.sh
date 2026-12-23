#!/usr/bin/env bash
# Swarm's release lines, and a Swarm built from one, for CI's jobs.
#
#	ci/build-swarm.sh lines         each version/X.Y.Z of coldspire/swarm, oldest first, as X.Y.Z
#	ci/build-swarm.sh build REF     builds that branch (once), and says where: the last line it prints
#
# CI's jobs give git the job's token first (.gitlab-ci.yml).
set -euo pipefail
repo=https://gitlab.coldspire.com/coldspire/swarm.git
case "${1:-}" in
lines)
	git ls-remote --heads "$repo" 'refs/heads/version/*' | sed 's|.*refs/heads/version/||' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -V
	;;
build)
	ref=${2:?give the branch}
	name=swarm-$(echo "$ref" | tr / -)
	out=${SWARM_BIN_DIR:-/usr/local/bin}/$name
	if [ ! -x "$out" ]; then
		src=$(mktemp -d)
		trap 'rm -rf "$src"' EXIT
		git clone -q --depth 1 --branch "$ref" --recurse-submodules --shallow-submodules "$repo" "$src/swarm"
		echo "Swarm from $ref, $(git -C "$src/swarm" rev-parse HEAD)" >&2
		(cd "$src/swarm" && go build -o "$out" .)
	fi
	echo "$out"
	;;
*)
	echo "usage: ci/build-swarm.sh lines | build REF" >&2
	exit 2
	;;
esac
