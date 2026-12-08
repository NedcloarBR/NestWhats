import {
	type AuthenticationCreds,
	BufferJSON,
	initAuthCreds,
	proto,
	type SignalDataSet,
	type SignalDataTypeMap,
	type SignalKeyStore,
} from "@whiskeysockets/baileys";
import type {
	BaileysAuthSession,
	BaileysAuthStore,
} from "./auth-store.interface.js";

export type AuthRecordType = keyof SignalDataTypeMap;

/** A record to write; `value: null` deletes it. */
export interface AuthRecordChange {
	type: AuthRecordType;
	id: string;
	value: string | null;
}

/**
 * The storage a session needs, in serialized strings. Implement this to keep
 * credentials anywhere — `createAuthSession` turns it into Baileys' auth
 * state. Every method is already scoped to one session.
 */
export interface AuthRecordBackend {
	readCreds(): Promise<string | undefined>;
	writeCreds(value: string): Promise<void>;
	/** Only the ids that exist; missing ones are left out. */
	read(type: AuthRecordType, ids: string[]): Promise<Map<string, string>>;
	/** Must apply every change or none: Baileys writes sessions and identity keys together. */
	write(changes: AuthRecordChange[]): Promise<void>;
	entries(type: AuthRecordType): AsyncIterable<readonly [string, string]>;
	ids(type: AuthRecordType): AsyncIterable<string>;
	/** Deletes every record but the credentials. */
	clear(): Promise<void>;
	close?(): Promise<void>;
}

export function encodeAuthValue(value: unknown): string {
	return JSON.stringify(value, BufferJSON.replacer);
}

export function decodeAuthValue<T extends AuthRecordType>(
	type: T,
	raw: string,
): SignalDataTypeMap[T] {
	const value = JSON.parse(raw, BufferJSON.reviver);
	// Stored as JSON, this one has to be a protobuf instance again or app
	// state sync cannot use it.
	if (type === "app-state-sync-key" && value) {
		return proto.Message.AppStateSyncKeyData.fromObject(
			value,
		) as unknown as SignalDataTypeMap[T];
	}
	return value as SignalDataTypeMap[T];
}

function toChanges(data: SignalDataSet): AuthRecordChange[] {
	const changes: AuthRecordChange[] = [];
	for (const type of Object.keys(data) as AuthRecordType[]) {
		const bucket = data[type];
		if (!bucket) continue;
		for (const [id, value] of Object.entries(bucket)) {
			changes.push({
				type,
				id,
				value:
					value === null || value === undefined ? null : encodeAuthValue(value),
			});
		}
	}
	return changes;
}

function keyStore(backend: AuthRecordBackend): SignalKeyStore {
	return {
		get: async (type, ids) => {
			const rows = await backend.read(type, ids);
			const out: { [id: string]: SignalDataTypeMap[typeof type] } = {};
			for (const [id, raw] of rows) out[id] = decodeAuthValue(type, raw);
			return out;
		},
		set: async (data) => {
			const changes = toChanges(data);
			if (changes.length) await backend.write(changes);
		},
		clear: () => backend.clear(),
		list: async function* (type) {
			for await (const [id, raw] of backend.entries(type)) {
				yield [id, decodeAuthValue(type, raw)] as const;
			}
		},
		listIds: (type) => backend.ids(type),
	};
}

/** Builds a Baileys auth session on top of any {@link AuthRecordBackend}. */
export async function createAuthSession(
	backend: AuthRecordBackend,
): Promise<BaileysAuthSession> {
	const raw = await backend.readCreds();
	const creds: AuthenticationCreds = raw
		? JSON.parse(raw, BufferJSON.reviver)
		: initAuthCreds();
	return {
		state: { creds, keys: keyStore(backend) },
		saveCreds: () => backend.writeCreds(encodeAuthValue(creds)),
		close: async () => {
			await backend.close?.();
		},
	};
}

export interface AuthStoreDefinition {
	/** Shown in logs. */
	kind: string;
	/** The backend for one session; called every time a client connects. */
	backend(sessionId: string): AuthRecordBackend | Promise<AuthRecordBackend>;
	/** Deletes everything kept for the session, credentials included. */
	remove(sessionId: string): Promise<void>;
}

/**
 * A store on whatever database the application already uses — its ORM, its
 * pool, its client — without writing the serialization:
 *
 * ```typescript
 * NestWhatsModule.forRootAsync({
 *   inject: [PrismaService],
 *   useFactory: (prisma: PrismaService) => ({
 *     adapters: [
 *       new BaileysAdapterFactory({
 *         authStore: createAuthStore({
 *           kind: 'prisma',
 *           backend: (sessionId) => new PrismaAuthBackend(prisma, sessionId),
 *           remove: async (sessionId) => {
 *             await prisma.baileysAuth.deleteMany({ where: { sessionId } });
 *           },
 *         }),
 *       }),
 *     ],
 *   }),
 * })
 * ```
 */
export function createAuthStore(
	definition: AuthStoreDefinition,
): BaileysAuthStore {
	return {
		kind: definition.kind,
		open: async (sessionId) =>
			createAuthSession(await definition.backend(sessionId)),
		remove: (sessionId) => definition.remove(sessionId),
	};
}
