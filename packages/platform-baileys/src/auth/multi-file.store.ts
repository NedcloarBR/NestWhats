import { rm } from "node:fs/promises";
import { join } from "node:path";
import { Logger } from "@nestjs/common";
import { useMultiFileAuthState } from "@whiskeysockets/baileys";
import type {
	BaileysAuthSession,
	BaileysAuthStore,
} from "./auth-store.interface.js";

export const DEFAULT_AUTH_DIR = ".baileys_auth";

/** `.baileys_auth` + `personal` -> `.baileys_auth/session-personal` */
export function sessionDirFor(
	authDir: string | undefined,
	sessionId: string | undefined,
): string {
	return join(authDir ?? DEFAULT_AUTH_DIR, `session-${sessionId ?? "default"}`);
}

let warned = false;

export interface MultiFileAuthStoreOptions {
	/** Each session gets a `session-<name>` folder inside it. Defaults to `.baileys_auth`. */
	dir?: string;
}

/**
 * One JSON file per key, in a folder per session — Baileys'
 * `useMultiFileAuthState`. The default, and deprecated upstream for
 * production: it is not safe across processes and a crash mid-write leaves a
 * corrupt file that stops the session from loading. Fine for development.
 */
export class MultiFileAuthStore implements BaileysAuthStore {
	public readonly kind = "multi-file";
	private readonly dir: string;

	public constructor(options: MultiFileAuthStoreOptions = {}) {
		this.dir = options.dir ?? DEFAULT_AUTH_DIR;
	}

	public async open(sessionId: string): Promise<BaileysAuthSession> {
		if (!warned) {
			warned = true;
			new Logger("BaileysAuth").warn(
				"Credentials are kept with useMultiFileAuthState, which Baileys does not recommend in production: it is not safe across processes, a crash mid-write can corrupt the session, and it keeps one file per message (the message secrets Baileys stores since 7.2). Set `authStore` to SqliteAuthStore or to a store on your own database with createAuthStore; existing sessions are imported on first start.",
			);
		}
		const { state, saveCreds } = await useMultiFileAuthState(
			sessionDirFor(this.dir, sessionId),
		);
		return { state, saveCreds, close: async () => {} };
	}

	public async remove(sessionId: string): Promise<void> {
		await rm(sessionDirFor(this.dir, sessionId), {
			recursive: true,
			force: true,
		});
	}
}
