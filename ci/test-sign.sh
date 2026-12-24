#!/usr/bin/env bash
# Tests ci/sign.sh and ci/sigs' keys, with throwaway keys made here and
# deleted with the folder they're in, each case in a clone of its own.
#
#	ci/test-sign.sh [SWARM]
#
# The plugin signed is Stripe, put at a version nobody has released.
set -euo pipefail
cd "$(dirname "$0")/.."
SWARM=$(command -v "${1:-${SWARM:-swarm}}")
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@localhost GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@localhost
unset SWARM_PLUGIN_SIGNING_KEY SWARM_PLUGIN_RELEASE_PUBKEY CI_DEBUG_TRACE
id=stripe version=999.0.0 branch=sign/stripe-v999.0.0

pubOf() { # pubOf SEED: its ed25519 public key, base64
	{ printf '\x30\x2e\x02\x01\x00\x30\x05\x06\x03\x2b\x65\x70\x04\x22\x04\x20'; base64 -d <<<"$1"; } |
		openssl pkey -inform DER -pubout -outform DER | tail -c 32 | base64
}
KEY=$(openssl rand -base64 32) OTHER=$(openssl rand -base64 32)
PUB=$(pubOf "$KEY") OTHERPUB=$(pubOf "$OTHER")
mkdir "$t/keys"
KEYFILE=$t/keys/key OTHERFILE=$t/keys/other
(umask 077; echo "$KEY" >"$KEYFILE"; echo "$OTHER" >"$OTHERFILE"; echo "not a key" >"$t/keys/bad"; : >"$t/keys/empty")

# base: this commit, with the plugin at that version and allowed to move
# to the throwaway key.
git clone -q "$PWD" "$t/base" 2>/dev/null
(
	cd "$t/base"
	jq --arg v "$version" '.version = $v' "plugins/$id/plugin.json" >"$t/json" && cat "$t/json" >"plugins/$id/plugin.json"
	# Its bundle, as this Swarm builds it, and not the signature with it.
	SWARM_DATA_DIR=$t/basekey "$SWARM" plugin pack "plugins/$id" -o "$t/p.zip" >/dev/null
	git checkout -q -- "plugins/$id/plugin.sig"
	echo "$id $version $PUB" >>ci/rekey
	git commit -qam "release $id $version"
)

# Swarms that misbehave: each is the real one, with something going wrong.
fake() { printf '#!/usr/bin/env bash\nset -e\nreal=%q\ndir=$3 zip=$5 key=$7 expect=$9\n%s\n' "$SWARM" "$2" >"$t/$1"; chmod +x "$t/$1"; }
fake writes-a-file 'echo x >"$dir/left-behind.js"; exec "$real" "$@"'
fake signs-a-stray 'cp -r "$dir" "$SWARM_DATA_DIR/copy"; echo x >"$SWARM_DATA_DIR/copy/left-behind.js"
"$real" plugin pack "$SWARM_DATA_DIR/copy" -o "$zip" --key "$key" --expect "$expect"; cp "$SWARM_DATA_DIR/copy/plugin.sig" "$dir/"'
fake ignores-the-key 'exec "$real" plugin pack "$dir" -o "$zip"'
fake prints-the-key 'cat "$key"; exec "$real" "$@"'
fake is-slow 'touch "$SWARM_DATA_DIR/../started"; sleep 3; exec "$real" "$@"'

# sign [KEYFILE] [PUB] [BRANCH] [SWARM]: ci/sign.sh in this case's clone.
sign() {
	SWARM_PLUGIN_SIGNING_KEY=${1-$KEYFILE} SWARM_PLUGIN_RELEASE_PUBKEY=${2-$PUB} TMPDIR=$PWD/../tmp \
		ci/sign.sh "${3:-$branch}" "${4:-$SWARM}"
}
sigs() { go run ./ci/sigs/main.go; }
commit() { git add -A && git commit -qm "$1"; }

passes_with_the_release_key() { sign && commit sig && sigs; }
passes_with_untracked_files_cleaned_first() {
	echo x >"plugins/$id/extra.js"
	echo '{}' >"plugins/$id/plugin.schema.json" # one git ignores
	sign && ! grep -E 'extra.js|plugin.schema.json' "plugins/$id/plugin.sig"
}
passes_for_todays_plugins_on_their_key() { git reset -q --hard HEAD~1; sigs; }
passes_the_release_after_the_move_with_no_line() {
	sign && git checkout -q HEAD -- ci/rekey && commit sig && git tag "$id/v$version"
	sed -i 's/"999.0.0"/"999.0.1"/' "plugins/$id/plugin.json"
	sed -i "/^$id /d" ci/rekey
	commit next
	sign "$KEYFILE" "$PUB" sign/$id-v999.0.1 && commit sig && sigs
}
fails_with_no_key() { sign ""; }
fails_with_a_key_that_isnt_one() { sign "$t/keys/bad"; }
fails_with_an_empty_key_file() { sign "$t/keys/empty"; }
fails_with_the_key_itself_not_its_file() { sign "$KEY"; }
fails_with_the_key_in_the_checkout() {
	cp "$KEYFILE" "plugins/$id/key"
	sign "$PWD/plugins/$id/key"
	rc=$?; rm "plugins/$id/key"; return "$rc"
}
fails_with_no_pubkey() { sign "$KEYFILE" ""; }
fails_with_another_pubkey() { sign "$KEYFILE" "$OTHERPUB"; }
fails_with_another_key() { sign "$OTHERFILE" "$PUB"; }
fails_when_pack_signs_with_its_own_key() { sign "$KEYFILE" "$PUB" "$branch" "$t/ignores-the-key"; }
fails_with_a_file_left_as_it_packs() { sign "$KEYFILE" "$PUB" "$branch" "$t/writes-a-file"; }
fails_with_a_file_signed_that_git_hasnt() { sign "$KEYFILE" "$PUB" "$branch" "$t/signs-a-stray"; }
fails_when_pack_prints_the_key() { sign "$KEYFILE" "$PUB" "$branch" "$t/prints-the-key"; }
fails_with_debug_trace() { CI_DEBUG_TRACE=true sign; }
fails_for_another_version() { sign "$KEYFILE" "$PUB" sign/$id-v999.0.1; }
fails_for_another_branch() { sign "$KEYFILE" "$PUB" "$id-v$version"; }
fails_for_a_version_already_tagged() { git tag "$id/v$version" HEAD~1; sign; }
fails_when_stopped() {
	(export SWARM_PLUGIN_SIGNING_KEY=$KEYFILE SWARM_PLUGIN_RELEASE_PUBKEY=$PUB TMPDIR=$PWD/../tmp
	exec ci/sign.sh "$branch" "$t/is-slow") &
	until [ -e ../tmp/started ]; do sleep 0.1; done
	kill -TERM $!
	rm ../tmp/started
	wait $!
	rc=$?; echo "stopped: $rc"; return "$rc"
}
fails_the_move_with_no_line() { sed -i "/^$id /d" ci/rekey; commit x; sign; }
fails_the_move_with_a_line_for_another_version() { sed -i "s/^$id $version/$id 999.0.1/" ci/rekey; commit x; sign; }
fails_the_move_with_a_line_for_another_key() { sign && sed -i "s|^$id .*|$id $version $OTHERPUB|" ci/rekey && commit x && sigs; }
fails_a_release_no_longer_signed() { git rm -q "plugins/$id/plugin.sig"; commit x; sigs; }
fails_a_key_changed_between_releases() { sign && commit sig && git tag "$id/v$version" HEAD~1 && sigs; }
fails_a_key_only_named() {
	jq --arg k "$PUB" --arg v "$version" '.key = $k | .version = $v' "plugins/$id/plugin.sig" >"$t/$1.json"
	mv "$t/$1.json" "plugins/$id/plugin.sig"; commit x; sigs
}

# Why each fails, in its log: a case that fails for another reason is wrong.
declare -A because=(
	[fails_with_no_key]="SWARM_PLUGIN_SIGNING_KEY is empty"
	[fails_with_a_key_that_isnt_one]="isn't a signing key"
	[fails_with_an_empty_key_file]="'s file is empty"
	[fails_with_the_key_itself_not_its_file]="isn't the path of a file"
	[fails_with_the_key_in_the_checkout]="the signing key is in the checkout"
	[fails_with_no_pubkey]="SWARM_PLUGIN_RELEASE_PUBKEY is empty"
	[fails_with_another_pubkey]="--expect isn't the signing key's public key, which is $PUB"
	[fails_with_another_key]="--expect isn't the signing key's public key, which is $OTHERPUB"
	[fails_when_pack_signs_with_its_own_key]="not by the release key, $PUB"
	[fails_with_a_file_left_as_it_packs]="git doesn't track left-behind.js"
	[fails_with_a_file_signed_that_git_hasnt]="signed but not committed"
	[fails_when_pack_prints_the_key]="wrote the signing key out"
	[fails_with_debug_trace]="CI_DEBUG_TRACE is on"
	[fails_for_another_version]="is at $version"
	[fails_for_another_branch]="isn't sign/ID-vVERSION"
	[fails_for_a_version_already_tagged]="is already tagged, and a tag is never moved"
	[fails_when_stopped]="stopped: 143"
	[fails_the_move_with_no_line]="signed by another key than"
	[fails_the_move_with_a_line_for_another_version]="signed by another key than"
	[fails_the_move_with_a_line_for_another_key]="signed by another key than"
	[fails_a_release_no_longer_signed]="won't take an unsigned update"
	[fails_a_key_changed_between_releases]="signed by another key than"
	[fails_a_key_only_named]="isn't signed by the key it names"
)

runCase() {
	mkdir -p "$t/$1/tmp" && git clone -q --shared "$t/base" "$t/$1/repo" 2>/dev/null && cd "$t/$1/repo"
	rc=0
	(set +e; "$1" "$1") >"$t/$1.log" 2>&1 || rc=$?
	why=
	case $1 in passes_*) [ "$rc" = 0 ] || why="it failed" ;; 
	*)
		grep -qF -- "${because[$1]}" "$t/$1.log" || why="it failed for another reason"
		[ "$rc" != 0 ] || why="it passed"
		# Nothing is left to take for a signature, but what was committed.
		[ -z "$(git status --porcelain --untracked-files=no)" ] || why="a plugin.sig is left"
		;;
	esac
	! grep -qF -e "$KEY" -e "$OTHER" "$t/$1.log" || why="the key is in its log"
	! grep -rqF --exclude-dir=.git -e "$KEY" -e "$OTHER" . ../tmp || why="the key is left in a file"
	[ -z "$(ls -A ../tmp)" ] || why="its data folder is left"
	echo "$why" >"$t/$1.result"
}
go run ./ci/sigs/main.go >/dev/null 2>&1 || true # built once, before the cases need it
cases=$(declare -F | awk '$3 ~ /^(passes|fails)_/ { print $3 }')
for c in $cases; do
	while [ "$(jobs -rp | wc -l)" -ge "${JOBS:-$(nproc)}" ]; do wait -n || true; done
	(runCase "$c") &
done
wait
bad=0
for c in $cases; do
	why=$(cat "$t/$c.result" 2>/dev/null || echo "it didn't run")
	if [ -n "$why" ]; then
		echo "WRONG $c: $why"
		sed 's/^/        /' "$t/$c.log"
		bad=1
		continue
	fi
	echo "ok    $c"
	case $c in
	fails_*) grep -m1 -F -- "${because[$c]}" "$t/$c.log" ;;
	*) grep -F "$id " "$t/$c.log" | grep -v '^==' | tail -2 ;;
	esac | sed 's/^/        /'
done
exit "$bad"
