#!/usr/bin/env bash
# Checks the catalog as Swarm reads it, and each plugin kept here: its
# entry matches it, what it builds from source is what's committed, it
# passes swarm plugin check and pack (which hold the overview to the
# listing's rules), its tests pass, and it installs as users get it: from
# a clone of what's committed, through its tag where one is here; and a
# committed plugin.sig signs exactly the files git keeps.
#
# It leaves the checkout as it found it: swarm plugin types and pack run
# on a copy of each plugin, so no plugin.sig is rewritten and no
# plugin.schema.json, swarm.d.ts or .swarm-bundle.js is left behind for
# the next commit to sign or take.
#
#   ci/check.sh [SWARM]     SWARM is the swarm binary, else the one on PATH
#
# SWARMS, a file of "ID BINARY" lines, gives a plugin a Swarm of its own,
# to install and check it with: the one its engines.swarm says it runs on
# (CI's, from ci/ranges swarm). The catalog is read with SWARM.
set -euo pipefail
cd "$(dirname "$0")/.."
SWARM=${1:-${SWARM:-swarm}}
JQ=${JQ:-jq}
work=$(mktemp -d)
before=$(git status --porcelain)
finish() {
	rc=$?
	rm -rf "$work"
	if [ "$(git status --porcelain)" != "$before" ]; then
		echo "ci/check.sh changed the checkout (git status differs from before it ran): its own bug, not a plugin's."
		git status --short
		[ "$rc" = 0 ] && rc=1
	fi
	exit "$rc"
}
trap finish EXIT

# swarmOf is the Swarm plugin $1 is installed and checked with.
swarmOf() {
	local s=""
	[ -n "${SWARMS:-}" ] && s=$(awk -v id="$1" '$1 == id { print $2 }' "$SWARMS")
	echo "${s:-$SWARM}"
}

echo "== the catalog"
# Under another name: swarm is the one Swarm reads from GitHub itself.
SWARM_DATA_DIR=$work/data "$SWARM" marketplace add . --name swarm-check --yes
SWARM_DATA_DIR=$work/data "$SWARM" marketplace list

# An entry kept in this repository: its folder, its id, its tags' prefix.
here=https://github.com/ColdspireLLC/swarm-marketplace.git
"$JQ" -c '.plugins[]' marketplace.json | while read -r p; do
	id=$("$JQ" -r .id <<<"$p")
	url=$("$JQ" -r '.source.git.url // empty' <<<"$p")
	[ "$url" = "$here" ] || continue
	dir=$("$JQ" -r .source.git.subdir <<<"$p")
	[ "$dir" = "plugins/$id" ] || { echo "$id: its subdir is $dir, not plugins/$id"; exit 1; }
	[ "$("$JQ" -r .id "$dir/plugin.json")" = "$id" ] || { echo "$id: $dir/plugin.json has another id"; exit 1; }
	[ "$("$JQ" -r .source.git.tagPrefix <<<"$p")" = "$id/" ] || { echo "$id: its tagPrefix isn't $id/"; exit 1; }
	[ -n "$("$JQ" -r '.source.git.range // empty' <<<"$p")" ] || { echo "$id: give its source a range, so updates follow its tags"; exit 1; }
	# Its card says what it asks for and adds before it's installed, from
	# the entry: as its plugin.json does, or the card offers what the
	# install doesn't ask for (Design's entry left webview out).
	for k in permissions adds; do
		want=$("$JQ" -S -c ".$k" "$dir/plugin.json")
		have=$("$JQ" -S -c ".$k" <<<"$p")
		[ "$want" = "$have" ] || { echo "$id: its entry's $k aren't its plugin.json's: copy them over."; echo "  plugin.json: $want"; echo "  entry:       $have"; exit 1; }
	done
done

# Each entry offers its plugin as it is here: a merge that takes an older
# catalog can't leave a range behind its release unseen.
go run ./ci/ranges/main.go

# A committed plugin.sig signs exactly the files committed beside it that
# pack signs, as they're committed: one that signs a file git ignores
# (plugin.schema.json, as Buds 0.18.1's did) fails every install of the
# release. Before anything here packs, and from HEAD, not the checkout.
# Only at a release: a plugin whose version isn't tagged yet, or whose tag
# is this commit. One already tagged elsewhere is between releases, its
# source edited and its sig left for the next release's pack: skipped.
echo "== plugin.sig against git"
go run ./ci/sigs/main.go

# What users install is a clone of a tag, which has only what's committed:
# a file signed but not committed (one git ignores, as plugin.schema.json)
# fails the install (SWARM-488). So each plugin installs here as Swarm
# installs it from the catalog, with git, from a repository of this
# commit's files alone: through its tag, ID/vVERSION, where one points here
# (a release's pipeline), else from the commit, before a tag is cut from it.
# The repository is made from the commit's tree (git archive), not fetched
# from this checkout, which CI clones shallow and detached.
echo "== installs as released"
released=$work/released
# Between releases (its version tagged at another commit, as ci/sigs
# skips it) a plugin's source changes and its plugin.sig waits for the next
# release's pack, so it installs here unsigned, its committed files alone,
# as Swarm installs a plugin with no plugin.sig: a sig is held to its files
# only at a release.
unsign() {
	local dir id version at
	for dir in plugins/*/; do
		id=$(basename "$dir")
		[ -f "$released/$dir/plugin.sig" ] || continue
		version=$("$JQ" -r .version "$dir/plugin.json")
		at=$(git rev-parse -q --verify "refs/tags/$id/v$version^{commit}" || true)
		if [ -n "$at" ] && [ "$at" != "$commit" ]; then
			rm "$released/$dir/plugin.sig"
			echo "$id $version: installed unsigned, $id/v$version is already tagged (between releases)" >>"$work/unsigned"
		fi
	done
}
setup() {
	commit=$(git rev-parse HEAD) &&
	mkdir "$released" &&
	git -c core.autocrlf=false archive --format=tar HEAD | tar -x -C "$released" &&
	unsign &&
	git -C "$released" init -q &&
	git -C "$released" -c core.autocrlf=false add -A -f &&
	git -C "$released" -c user.name=check -c user.email=check@localhost commit -q -m "$commit" &&
	git -C "$released" branch -M released
}
setup >"$work/setup.log" 2>&1 || {
	cat "$work/setup.log"
	echo "ci/check.sh couldn't make a repository of this commit to install from (above): its own failure, not a plugin's."
	exit 1
}
[ -f "$work/unsigned" ] && cat "$work/unsigned"
for dir in plugins/*/; do
	id=$(basename "$dir")
	version=$("$JQ" -r .version "$dir/plugin.json")
	src="git:file://$released@released"
	if [ "$(git rev-parse -q --verify "refs/tags/$id/v$version^{commit}" || true)" = "$commit" ]; then
		git -C "$released" tag "$id/v$version" released
		src="git:file://$released@=$version"
	fi
	S=$(swarmOf "$id")
	echo "-- $id $version, $src, with $S"
	if ! SWARM_DATA_DIR=$work/installs "$S" plugin install "$src" --subdirectory "plugins/$id" --tag-prefix "$id/" --yes >"$work/install.log" 2>&1; then
		cat "$work/install.log"
		if grep -q "aren't those signed" "$work/install.log"; then
			echo "$id $version doesn't install as users get it: its plugin.sig lists files that aren't committed as signed. Pack it again in a clean checkout (swarm plugin pack refuses files git doesn't track) and commit what pack wrote."
		else
			echo "$id $version didn't install from a clean copy of this commit (above)."
		fi
		exit 1
	fi
done

for dir in plugins/*/; do
	id=$(basename "$dir")
	"$JQ" -e --arg id "$id" '.plugins[] | select(.id == $id)' marketplace.json >/dev/null || { echo "$dir has no entry in marketplace.json"; exit 1; }
	# Committed, not only here: an install from git has only what's committed.
	if [ -f "$dir/package.json" ] && ! git ls-files --error-unmatch "$dir/.swarm-bundle.js" >/dev/null 2>&1; then
		echo "$id has packages but no committed .swarm-bundle.js: an install has no node_modules (ci/bundle.sh $id, then commit it)"
		exit 1
	fi
	S=$(swarmOf "$id")
	echo "== $id, with $S"
	# What a plugin builds from source it keeps (a WebAssembly module, say)
	# is committed: each build.sh of its folders says it's what its source
	# builds, with --check.
	for b in "$dir"*/build.sh; do
		[ -f "$b" ] && "$b" --check
	done
	# On a copy: types writes plugin.schema.json and swarm.d.ts, pack
	# signs whatever is there into plugin.sig, and neither belongs in the
	# checkout. The tests' screenshots come back, for CI's artifacts.
	copy=$work/plugins/$id
	mkdir -p "$work/plugins"
	cp -a "${dir%/}" "$copy"
	rm -rf "$copy/test-shots"
	# With a data folder of its own: pack signs with the key in Swarm's, and
	# makes one there where there's none, which in the user's own
	# (~/.config/Swarm) would sign what they pack next as a stranger's.
	(export SWARM_DATA_DIR=$work/pack && cd "$copy" && "$S" plugin types . >/dev/null && "$S" plugin check . && "$S" plugin pack . -o "$work/$id.zip" && "$S" plugin test .) || failed=$?
	if [ -d "$copy/test-shots" ]; then
		rm -rf "$dir/test-shots"
		cp -a "$copy/test-shots" "$dir/test-shots"
	fi
	rm -rf "$copy"
	[ "${failed:-0}" = 0 ] || exit "$failed"
done
