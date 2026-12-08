#!/usr/bin/env node
/**
 * Releases every package with releasable commits since its last tag.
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
 * Usage: node scripts/release.mjs [--publish [--dry-run]]
 *   (no flag)  print what would be released; touches nothing
 *   --publish  release for real — what the Release workflow runs
 *   --dry-run  with --publish, run each release-it in dry-run mode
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

const summary = [];
for (const dir of PACKAGES) {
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
	if (!publish) continue;
	const args = ["release-it", release.next, "--ci", "--npm.skipChecks"];
	if (dryRun) args.push("--dry-run");
	execFileSync("yarn", args, { cwd: dir, stdio: "inherit" });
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
		`## Release${dryRun ? " (dry run)" : ""}\n\n${body}\n`,
	);
}
