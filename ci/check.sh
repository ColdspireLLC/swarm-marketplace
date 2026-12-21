#!/usr/bin/env bash
# Checks the catalog as Swarm reads it, and each plugin kept here: its
# entry matches it, what it builds from source is what's committed, it
# passes swarm plugin check and pack (which hold the overview to the
# listing's rules), its tests pass, and it installs as users get it: from
# a clone of what's committed, through its tag where one is here.
#
#   ci/check.sh [SWARM]     SWARM is the swarm binary, else the one on PATH
set -euo pipefail
cd "$(dirname "$0")/.."
SWARM=${1:-${SWARM:-swarm}}
JQ=${JQ:-jq}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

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
done

# What users install is a clone of a tag, which has only what's committed:
# a file signed but not committed (one git ignores, as plugin.schema.json)
# fails the install (SWARM-488). So each plugin installs here as Swarm
# installs it from the catalog, from a clean clone of this commit: through
# its tag, ID/vVERSION, where one points here (a release's pipeline), else
# from the commit itself, before a tag is cut from it.
echo "== installs as released"
commit=$(git rev-parse HEAD)
git init -q "$work/released"
git -C "$work/released" fetch -q "$PWD" "$commit:refs/heads/released"
for dir in plugins/*/; do
	id=$(basename "$dir")
	version=$("$JQ" -r .version "$dir/plugin.json")
	src="git:file://$work/released@released"
	if [ "$(git rev-parse -q --verify "refs/tags/$id/v$version^{commit}" || true)" = "$commit" ]; then
		git -C "$work/released" fetch -q "$PWD" "refs/tags/$id/v$version:refs/tags/$id/v$version"
		src="git:file://$work/released@=$version"
	fi
	echo "-- $id $version, $src"
	SWARM_DATA_DIR=$work/installs "$SWARM" plugin install "$src" --subdirectory "plugins/$id" --tag-prefix "$id/" --yes >"$work/install.log" 2>&1 || {
		cat "$work/install.log"
		echo "$id $version doesn't install from what's committed: users would get this. Its plugin.sig lists files the commit hasn't? Pack it again in a clean checkout and commit what pack wrote."
		exit 1
	}
done

for dir in plugins/*/; do
	id=$(basename "$dir")
	"$JQ" -e --arg id "$id" '.plugins[] | select(.id == $id)' marketplace.json >/dev/null || { echo "$dir has no entry in marketplace.json"; exit 1; }
	# Committed, not only here: an install from git has only what's committed.
	if [ -f "$dir/package.json" ] && ! git ls-files --error-unmatch "$dir/.swarm-bundle.js" >/dev/null 2>&1; then
		echo "$id has packages but no committed .swarm-bundle.js: an install has no node_modules (ci/bundle.sh $id, then commit it)"
		exit 1
	fi
	echo "== $id"
	# What a plugin builds from source it keeps (a WebAssembly module, say)
	# is committed: each build.sh of its folders says it's what its source
	# builds, with --check.
	for b in "$dir"*/build.sh; do
		[ -f "$b" ] && "$b" --check
	done
	(cd "$dir" && "$SWARM" plugin types . >/dev/null && "$SWARM" plugin check . && "$SWARM" plugin pack . -o "$work/$id.zip" && "$SWARM" plugin test .)
done
