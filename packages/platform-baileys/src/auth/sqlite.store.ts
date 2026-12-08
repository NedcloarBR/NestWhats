import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { useSqliteAuthState } from "@whiskeysockets/baileys";
import type {
	BaileysAuthSession,
	BaileysAuthStore,
} from "./auth-store.interface.js";
import { DEFAULT_AUTH_DIR } from "./multi-file.store.js";

export interface SqliteAuthStoreOptions {
	/** Each session is one `session-<name>.sqlite` file in it. Defaults to `.baileys_auth`. */
	dir?: string;
}

/**
 * Baileys' own `useSqliteAuthState`, one database file per session: atomic
 * writes and safe across processes. Needs `better-sqlite3` installed.
 */
export class SqliteAuthStore implements BaileysAuthStore {
	public readonly kind = "sqlite";
	private readonly dir: string;
	private readonly handles = new Map<string, () => void>();

	public constructor(options: SqliteAuthStoreOptions = {}) {
		this.dir = options.dir ?? DEFAULT_AUTH_DIR;
	}

	public fileFor(sessionId: string): string {
		return join(this.dir, `session-${sessionId}.sqlite`);
	}

	public async open(sessionId: string): Promise<BaileysAuthSession> {
		this.release(sessionId);
		await mkdir(this.dir, { recursive: true });
		const { state, saveCreds, close } = await useSqliteAuthState({
			dbPath: this.fileFor(sessionId),
		});
		this.handles.set(sessionId, close);
		return {
			state,
			saveCreds,
			close: async () => {
				if (this.handles.get(sessionId) === close) this.release(sessionId);
			},
		};
	}

	public async remove(sessionId: string): Promise<void> {
		this.release(sessionId);
		const file = this.fileFor(sessionId);
		// WAL mode leaves two companions next to the database.
		await Promise.all(
			[file, `${file}-wal`, `${file}-shm`].map((path) =>
				rm(path, { force: true }),
			),
		);
	}

	private release(sessionId: string): void {
		const close = this.handles.get(sessionId);
		this.handles.delete(sessionId);
		close?.();
	}
}
