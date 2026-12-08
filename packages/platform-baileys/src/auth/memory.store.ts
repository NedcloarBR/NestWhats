import type {
	BaileysAuthSession,
	BaileysAuthStore,
} from "./auth-store.interface.js";
import {
	type AuthRecordBackend,
	type AuthRecordType,
	createAuthSession,
} from "./record-session.js";

interface MemorySession {
	creds?: string;
	records: Map<string, string>;
}

const recordKey = (type: AuthRecordType, id: string): string =>
	`${type}\0${id}`;

function memoryBackend(session: MemorySession): AuthRecordBackend {
	async function* entries(type: AuthRecordType) {
		const prefix = recordKey(type, "");
		for (const [key, value] of session.records) {
			if (key.startsWith(prefix))
				yield [key.slice(prefix.length), value] as const;
		}
	}
	return {
		readCreds: async () => session.creds,
		writeCreds: async (value) => {
			session.creds = value;
		},
		read: async (type, ids) => {
			const found = new Map<string, string>();
			for (const id of ids) {
				const value = session.records.get(recordKey(type, id));
				if (value !== undefined) found.set(id, value);
			}
			return found;
		},
		write: async (changes) => {
			for (const { type, id, value } of changes) {
				if (value === null) session.records.delete(recordKey(type, id));
				else session.records.set(recordKey(type, id), value);
			}
		},
		entries,
		ids: async function* (type) {
			for await (const [id] of entries(type)) yield id;
		},
		clear: async () => {
			session.records.clear();
		},
	};
}

/**
 * Keeps credentials in the process: every restart starts unpaired. For tests
 * and throwaway clients.
 */
export class MemoryAuthStore implements BaileysAuthStore {
	public readonly kind = "memory";
	private readonly sessions = new Map<string, MemorySession>();

	public open(sessionId: string): Promise<BaileysAuthSession> {
		let session = this.sessions.get(sessionId);
		if (!session) {
			session = { records: new Map() };
			this.sessions.set(sessionId, session);
		}
		return createAuthSession(memoryBackend(session));
	}

	public async remove(sessionId: string): Promise<void> {
		this.sessions.delete(sessionId);
	}
}
