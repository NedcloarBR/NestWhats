#!/usr/bin/env bash
# Prints the commits in <tested>..<head> that CI never covered and that could
# change what gets built. Two kinds are skipped, since CI never runs on them:
#   - commits touching only .github/** (CI ignores those paths);
#   - the Release workflow's own commits: pushed with GITHUB_TOKEN, they start
#     no workflow, and they only bump a version and prepend a changelog.
# Usage: scripts/untested-commits.sh <tested> <head>
set -euo pipefail

tested="$1"
head="$2"
bot="41898282+github-actions[bot]@users.noreply.github.com"

only_github() {
	! git diff --name-only "$1^" "$1" | grep -qv '^\.github/'
}

release_commit() {
	local sha="$1"
	[ "$(git log -1 --format=%ae "$sha")" = "$bot" ] || return 1
	git log -1 --format=%s "$sha" | grep -qE '^chore(\([a-z0-9-]+\))?: release ' || return 1
	git diff --name-only "$sha^" "$sha" |
		grep -qvE '^packages/[^/]+/(package\.json|CHANGELOG\.md)$' && return 1
	# In package.json, nothing but the "version" line may change.
	! git show --format= --unified=0 "$sha" -- 'packages/*/package.json' |
		grep -E '^[+-]' | grep -vE '^(\+\+\+|---) ' | grep -qvE '^[+-]\s*"version": '
}

for sha in $(git rev-list "$tested..$head"); do
	only_github "$sha" || release_commit "$sha" || git log -1 --format='%h %s' "$sha"
done
