#!/usr/bin/env bash
# Signs a plugin's release with the release key: the sign job's script.
# It writes plugins/ID/plugin.sig, for the release's merge request.
#
#	ci/sign.sh sign/ID-vVERSION [SWARM]
#
# SWARM is the swarm to pack with, else one built from the newest release
# line. The key is $SWARM_PLUGIN_SIGNING_KEY (an ed25519 seed, base64),
# the key it must turn out to be $SWARM_PLUGIN_RELEASE_PUBKEY.
#
# swarm plugin pack makes a key of its own when it finds none, and signs
# with that: so nothing here trusts that pack signed with the key given.
# ci/sigs reads what it wrote, and unless the release key signed it, and
# exactly this commit's files, this fails and takes the plugin.sig back.
#
# The key is never printed: tracing is off, no child has it in its
# environment, and what pack says is shown only once it's known not to
# have the key in it.
set +x
set -euo pipefail
cd "$(dirname "$0")/.."

key=${SWARM_PLUGIN_SIGNING_KEY:-}
unset SWARM_PLUGIN_SIGNING_KEY
pub=${SWARM_PLUGIN_RELEASE_PUBKEY:-}
die() { echo "ci/sign.sh: $*" >&2; exit 1; }

# GitLab's debug log prints every variable a job has.
[ "${CI_DEBUG_TRACE:-false}" != true ] || die "CI_DEBUG_TRACE is on: it logs the job's variables. Turn it off."
[ -n "$key" ] || die "SWARM_PLUGIN_SIGNING_KEY is empty. It's set for the environment plugin-signing and protected branches only: is this branch protected?"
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
(umask 077 && printf '%s\n' "$key" >"$data/plugin-signing.key")
chmod 600 "$data/plugin-signing.key"

packed=0
SWARM_DATA_DIR=$data "$swarm" plugin pack "$dir" -o "$data/$id.zip" >"$data/pack.log" 2>&1 || packed=$?
rm -f "$data/plugin-signing.key"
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
