import { access } from "node:fs/promises";
import { join } from "node:path";
import {
	type MigrateAuthStateOptions,
	migrateAuthState,
	useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import type { BaileysAuthSession } from "./auth-store.interface.js";

export interface LegacyImportResult {
	imported: boolean;
	verified?: boolean;
	warnings?: string[];
}

/**
 * Copies a session folder written by `useMultiFileAuthState` into `session`,
 * so moving to another store does not mean pairing again. Only runs while the
 * destination has never been linked; the folder is read, never changed.
 */
export async function importLegacySession(
	legacyDir: string,
	session: BaileysAuthSession,
	logger?: MigrateAuthStateOptions["logger"],
): Promise<LegacyImportResult> {
	if (session.state.creds.me) return { imported: false };
	const hasLegacy = await access(join(legacyDir, "creds.json")).then(
		() => true,
		() => false,
	);
	if (!hasLegacy) return { imported: false };

	const legacy = await useMultiFileAuthState(legacyDir);
	if (!legacy.state.creds.me) return { imported: false };
	const result = await migrateAuthState({
		from: legacy.state,
		to: session.state,
		logger,
	});
	await session.saveCreds();
	return {
		imported: true,
		verified: result.verified,
		warnings: result.warnings,
	};
}
