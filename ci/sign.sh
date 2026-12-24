#!/usr/bin/env bash
# Signs a plugin's release with the release key: the sign job's script.
# It writes plugins/ID/plugin.sig, for the release's merge request.
#
#	ci/sign.sh sign/ID-vVERSION [SWARM]
#
# SWARM is the swarm to pack with, else one built from the newest release
# line. $SWARM_PLUGIN_SIGNING_KEY is the path of the file that holds the
# key, an ed25519 seed in base64 (in GitLab, a variable of type File), and
# $SWARM_PLUGIN_RELEASE_PUBKEY the public key it must turn out to be.
#
# pack is told both (--key, --expect), and refuses another key before it
# writes anything. It isn't taken at its word: ci/sigs reads what it
# wrote, and unless the release key signed it, and exactly this commit's
# files, this fails and takes the plugin.sig back.
#
# The key is never printed: tracing is off, no command is given it but as
# its file, and what pack says is shown only once it's known not to have
# the key in it.
set +x
set -euo pipefail
cd "$(dirname "$0")/.."

keyfile=${SWARM_PLUGIN_SIGNING_KEY:-}
unset SWARM_PLUGIN_SIGNING_KEY
pub=${SWARM_PLUGIN_RELEASE_PUBKEY:-}
die() { echo "ci/sign.sh: $*" >&2; exit 1; }

# GitLab's debug log prints every variable a job has.
[ "${CI_DEBUG_TRACE:-false}" != true ] || die "CI_DEBUG_TRACE is on: it logs the job's variables. Turn it off."
[ -n "$keyfile" ] || die "SWARM_PLUGIN_SIGNING_KEY is empty. It's set for the environment plugin-signing and protected branches only: is this branch protected?"
# Not saying what it is: of type Variable, it's the key.
[ -f "$keyfile" ] || die "SWARM_PLUGIN_SIGNING_KEY isn't the path of a file: make it a variable of type File."
case "$(realpath "$keyfile")" in "$PWD"/*) die "the signing key is in the checkout: keep it elsewhere" ;; esac
key=$(tr -d '[:space:]' <"$keyfile") # to know it, should pack print it
[ -n "$key" ] || die "SWARM_PLUGIN_SIGNING_KEY's file is empty"
[ -n "$pub" ] || die "SWARM_PLUGIN_RELEASE_PUBKEY is empty: it's the public key that must sign this."

ref=${1:?give the branch, sign/ID-vVERSION}
[[ $ref =~ ^sign/([a-z0-9][a-z0-9-]*)-v([0-9]+\.[0-9]+\.[0-9]+)$ ]] || die "$ref isn't sign/ID-vVERSION"
id=${BASH_REMATCH[1]} version=${BASH_REMATCH[2]}
dir=plugins/$id
[ -f "$dir/plugin.json" ] || die "there's no $dir/plugin.json"
is=$(jq -r .version "$dir/plugin.json")
[ "$is" = "$version" ] || die "$ref is for $version, but $dir/plugin.json is at $is"
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "the checkout has changes that aren't committed"

swarm=${2:-}
if [ -z "$swarm" ]; then
	newest=$(ci/build-swarm.sh lines | tail -1)
	[ -n "$newest" ] || die "coldspire/swarm has no version/X.Y.Z branch"
	swarm=$(ci/build-swarm.sh build "version/$newest")
fi

data=$(mktemp -d "${TMPDIR:-/tmp}/plugin-signing.XXXXXX")
signed=
finish() {
	rc=$?
	rm -rf "$data"
	# What failed isn't left to be taken for a signature.
	[ -n "$signed" ] || { rm -f "$dir/plugin.sig"; git checkout -q -- "$dir"; }
	exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "== $id $version at $(git rev-parse HEAD)"
git clean -qxdf -- "$dir"
rm -f "$dir/plugin.sig" # so the one checked below is the one pack wrote

packed=0
SWARM_DATA_DIR=$data "$swarm" plugin pack "$dir" -o "$data/$id.zip" --key "$keyfile" --expect "$pub" >"$data/pack.log" 2>&1 || packed=$?
# By the shell itself: a command's arguments can be read by others.
if [[ "$(cat "$data/pack.log" "$dir/plugin.sig" 2>/dev/null || true)" == *"$key"* ]]; then
	die "swarm plugin pack wrote the signing key out: nothing of it is shown or kept"
fi
cat "$data/pack.log"
[ "$packed" = 0 ] || die "swarm plugin pack failed (above)"

# Signed by the release key, for exactly the files git has at this commit,
# and by the key the release before it had, or a line of ci/rekey.
go run ./ci/sigs/main.go signed "$id" "$pub"
signed=1
echo "== signed: $dir/plugin.sig. Commit it on the release's merge request."
