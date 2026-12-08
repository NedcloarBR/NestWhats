import type { AuthenticationState } from "@whiskeysockets/baileys";

/** One client's credentials, open for the lifetime of a socket. */
export interface BaileysAuthSession {
	readonly state: AuthenticationState;
	/** Persists `state.creds`; called on every `creds.update`. */
	saveCreds(): Promise<void>;
	/** Releases what `open` acquired. The stored data stays. */
	close(): Promise<void>;
}

/**
 * Where Baileys credentials live. One store serves every client of a factory,
 * so everything it keeps is scoped by `sessionId` — the client's name.
 *
 * Built in: files (the default, for development), SQLite and memory. For the
 * database the application already uses, implement an `AuthRecordBackend`
 * with its own client or ORM and wrap it with `createAuthStore`, which does
 * the serialization.
 */
export interface BaileysAuthStore {
	/** Shown in logs. */
	readonly kind: string;
	/** Loads the session, creating empty credentials when there are none. */
	open(sessionId: string): Promise<BaileysAuthSession>;
	/** Deletes the session for good; the next `open` starts unpaired. */
	remove(sessionId: string): Promise<void>;
}
