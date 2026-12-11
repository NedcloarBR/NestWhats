import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { Logger } from "@nestjs/common";

/** Answers whether a package can be imported from this one. */
export type ModuleResolver = (specifier: string) => boolean;

const require = createRequire(import.meta.url);

export const resolveModule: ModuleResolver = (specifier) => {
	try {
		import.meta.resolve(specifier);
		return true;
	} catch {
		// Older runtimes and test loaders lack import.meta.resolve.
	}
	try {
		require.resolve(specifier);
		return true;
	} catch {
		return false;
	}
};

/**
 * What calls need and is not installed. `node-datachannel` carries the media
 * unless a `dialRelay` replaces it, and `baileys-voip` only loads it on the
 * first call — checked here so its absence shows up at startup instead.
 */
export function missingVoipPackages(
	needsDatachannel: boolean,
	resolve: ModuleResolver,
): string[] {
	const wanted = needsDatachannel
		? ["baileys-voip", "node-datachannel"]
		: ["baileys-voip"];
	return wanted.filter((name) => !resolve(name));
}

export type PackageManager = "npm" | "yarn" | "pnpm" | "bun";

const LOCKFILES: ReadonlyArray<readonly [string, PackageManager]> = [
	["pnpm-lock.yaml", "pnpm"],
	["yarn.lock", "yarn"],
	["bun.lock", "bun"],
	["bun.lockb", "bun"],
	["package-lock.json", "npm"],
];

/**
 * The package manager the application uses: the one that started the process
 * when a script did (`npm_config_user_agent`), otherwise the one whose
 * lockfile sits in the working directory. npm when neither says.
 */
export function detectPackageManager(
	env: NodeJS.ProcessEnv = process.env,
	cwd: string = process.cwd(),
	exists: (path: string) => boolean = existsSync,
): PackageManager {
	const agent = env.npm_config_user_agent?.split("/")[0];
	if (
		agent === "npm" ||
		agent === "yarn" ||
		agent === "pnpm" ||
		agent === "bun"
	) {
		return agent;
	}
	const lockfile = LOCKFILES.find(([file]) => exists(join(cwd, file)));
	return lockfile?.[1] ?? "npm";
}

export function installCommand(
	manager: PackageManager,
	packages: readonly string[],
): string {
	const verb = manager === "npm" ? "i" : "add";
	return `${manager} ${verb} ${packages.join(" ")}`;
}

export function missingVoipMessage(
	missing: readonly string[],
	manager: PackageManager = detectPackageManager(),
): string {
	const names = missing.map((name) => `\`${name}\``).join(" and ");
	return `Calls need ${names} installed next to @nestwhats/platform-baileys: \`${installCommand(manager, missing)}\``;
}

const warned = new Set<string>();

/** Logs each distinct warning once per process: reconnects do not repeat it. */
export function warnOnce(context: string, message: string): void {
	if (warned.has(message)) return;
	warned.add(message);
	new Logger(context).warn(message);
}
