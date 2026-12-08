#!/usr/bin/env node
/**
 * Releases the packages with releasable commits since their last tag — all of
 * them, or only the ones named. Run by hand through the Release workflow.
 *
 * The bump comes from Conventional Commits, read through git-cliff with the
 * same parsers that write the changelog: a breaking change is major, `feat`
 * is minor, `fix` / `perf` / a security fix is patch. Anything else — docs,
 * refactors, tests, chores — is recorded in the next changelog but does not
 * cause a release on its own.
 *
 * Each release is the package's own `release-it`, unchanged: it builds, bumps,
 * writes the changelog, commits, tags, publishes and creates the GitHub
 * release. Packages go in dependency order, the core first.
 *
 * Usage: node scripts/release.mjs [--packages <list>] [--publish [--dry-run]]
 *   (no flag)          print what would be released; touches nothing
 *   --packages <list>  comma-separated folder names (core,platform-baileys)
 *                      or "all", the default
 *   --publish          release for real — what the Release workflow runs
 *   --dry-run          with --publish, run each release-it in dry-run mode
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const PACKAGES = [
	"packages/core",
	"packages/locale",
	"packages/platform-baileys",
	"packages/platform-wwjs",
	"packages/webhook",
	"packages/dashboard",
];

const RELEASING_GROUPS = new Set([
	"Features",
	"Bug Fixes",
	"Performance",
	"Security",
]);
const BUMP_ORDER = ["patch", "minor", "major"];
const publish = process.argv.includes("--publish");
const dryRun = process.argv.includes("--dry-run");
const selected = selectPackages(
	process.argv[process.argv.indexOf("--packages") + 1],
);

/** `core,platform-baileys` -> their folders, in release order; `all` or nothing -> every one. */
function selectPackages(list) {
	if (!process.argv.includes("--packages") || !list || list.trim() === "all") {
		return PACKAGES;
	}
	const names = list
		.split(",")
		.map((name) => name.trim())
		.filter(Boolean);
	const known = new Map(PACKAGES.map((dir) => [dir.split("/").pop(), dir]));
	const unknown = names.filter((name) => !known.has(name));
	if (unknown.length) {
		console.error(
			`Unknown package(s): ${unknown.join(", ")}. Known: ${[...known.keys()].join(", ")}`,
		);
		process.exit(1);
	}
	return PACKAGES.filter((dir) => names.includes(dir.split("/").pop()));
}

function run(command, args, options = {}) {
	return execFileSync(command, args, {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "inherit"],
		...options,
	});
}

function escapeRegExp(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `<!-- 00 -->Features` -> `Features` */
function groupName(group) {
	return group.replace(/<!--.*?-->/g, "").trim();
}

function bumpFor(commits) {
	let bump;
	for (const commit of commits) {
		const level = commit.breaking
			? "major"
			: groupName(commit.group) === "Features"
				? "minor"
				: RELEASING_GROUPS.has(groupName(commit.group))
					? "patch"
					: undefined;
		if (level && BUMP_ORDER.indexOf(level) > BUMP_ORDER.indexOf(bump ?? "")) {
			bump = level;
		}
	}
	return bump;
}

function increment(version, bump) {
	const [major, minor, patch] = version.split("-")[0].split(".").map(Number);
	if (bump === "major") return `${major + 1}.0.0`;
	if (bump === "minor") return `${major}.${minor + 1}.0`;
	return `${major}.${minor}.${patch + 1}`;
}

function plan(dir) {
	const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
	const config = JSON.parse(
		readFileSync(join(dir, ".release-it.json"), "utf8"),
	);
	const tagPrefix = config.git.tagName.replace("${version}", "");
	const context = run("git", [
		"cliff",
		"--unreleased",
		"--context",
		"--config",
		"cliff.toml",
		"--include-path",
		`${dir}/**`,
		"--tag-pattern",
		`^${escapeRegExp(tagPrefix)}[0-9]`,
	]);
	const commits = JSON.parse(context).flatMap((release) => release.commits);
	const bump = bumpFor(commits);
	return {
		dir,
		name: manifest.name,
		current: manifest.version,
		bump,
		next: bump ? increment(manifest.version, bump) : undefined,
		commits: commits.length,
	};
}

function compareVersions(a, b) {
	const [x, y] = [a, b].map((v) => v.split("-")[0].split(".").map(Number));
	for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
	return 0;
}

/**
 * A package must not go out requiring a sibling version that is not on npm
 * yet — `platform-baileys` asking for `nestwhats ^4.1.0` while the core is
 * still 4.0.2. The sibling has to be released in the same run.
 */
function unmetPeers(releases) {
	const versions = new Map(
		PACKAGES.map((dir) => {
			const manifest = JSON.parse(
				readFileSync(join(dir, "package.json"), "utf8"),
			);
			return [manifest.name, manifest.version];
		}),
	);
	for (const release of releases) versions.set(release.name, release.next);
	const problems = [];
	for (const release of releases) {
		const manifest = JSON.parse(
			readFileSync(join(release.dir, "package.json"), "utf8"),
		);
		for (const [peer, range] of Object.entries(
			manifest.peerDependencies ?? {},
		)) {
			const available = versions.get(peer);
			const floor = range.match(/(\d+\.\d+\.\d+)/)?.[1];
			if (available && floor && compareVersions(available, floor) < 0) {
				problems.push(
					`${release.name} needs ${peer} ${range}, which is still ${available}: release ${peer} in the same run`,
				);
			}
		}
	}
	return problems;
}

const releases = [];
for (const dir of selected) {
	const release = plan(dir);
	if (!release.next) {
		console.log(
			`${release.name}: nothing to release (${release.commits} commit(s) since the last tag)`,
		);
		continue;
	}
	console.log(
		`${release.name}: ${release.current} -> ${release.next} (${release.bump})`,
	);
	releases.push(release);
}

const problems = unmetPeers(releases);
if (problems.length) {
	for (const problem of problems) console.error(problem);
	process.exit(1);
}

const summary = [];
for (const release of publish ? releases : []) {
	const args = ["release-it", release.next, "--ci", "--npm.skipChecks"];
	if (dryRun) args.push("--dry-run");
	execFileSync("yarn", args, { cwd: release.dir, stdio: "inherit" });
	// Even in dry-run, release-it really runs `npm version`, which rewrites
	// package.json; left there, it fails the next package's clean-tree check.
	if (dryRun) run("git", ["checkout", "HEAD", "--", release.dir]);
	summary.push(
		`| \`${release.name}\` | ${release.current} | ${release.next} | ${release.bump} |`,
	);
}

if (process.env.GITHUB_STEP_SUMMARY) {
	const body = summary.length
		? ["| Package | From | To | Bump |", "|---|---|---|---|", ...summary].join(
				"\n",
			)
		: "Nothing to release.";
	appendFileSync(
		process.env.GITHUB_STEP_SUMMARY,
		`## Release${dryRun || !publish ? " (dry run)" : ""}\n\n${body}\n`,
	);
}
