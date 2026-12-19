import { mkdtemp, readdir, rm } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proto, useMultiFileAuthState } from "baileys";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	type BaileysAuthStore,
	importLegacySession,
	MemoryAuthStore,
	SqliteAuthStore,
} from "../src/auth/index.js";

let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "nestwhats-auth-"));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

const stores: Array<[string, () => BaileysAuthStore]> = [
	["memory", () => new MemoryAuthStore()],
	["sqlite", () => new SqliteAuthStore({ dir })],
];

describe.each(stores)("%s store", (_, makeStore) => {
	it("round-trips binary keys and revives app state keys as protobuf", async () => {
		const store = makeStore();
		const session = await store.open("a");
		await session.state.keys.set({
			session: { "1.0": new Uint8Array([1, 2, 3]) },
			"app-state-sync-key": {
				k1: proto.Message.AppStateSyncKeyData.fromObject({
					keyData: new Uint8Array([9]),
				}),
			},
		});
		await session.close();

		const reopened = await store.open("a");
		const sessions = await reopened.state.keys.get("session", ["1.0", "2.0"]);
		expect(Buffer.from(sessions["1.0"] as Uint8Array)).toEqual(
			Buffer.from([1, 2, 3]),
		);
		expect(sessions["2.0"]).toBeUndefined();
		const { k1 } = await reopened.state.keys.get("app-state-sync-key", ["k1"]);
		expect(k1).toBeInstanceOf(proto.Message.AppStateSyncKeyData);
		await reopened.close();
	});

	it("deletes a key written as null", async () => {
		const store = makeStore();
		const session = await store.open("a");
		await session.state.keys.set({ "lid-mapping": { x: "1@lid" } });
		await session.state.keys.set({ "lid-mapping": { x: null } });
		expect(await session.state.keys.get("lid-mapping", ["x"])).toEqual({});
		await session.close();
	});

	it("persists creds only through saveCreds", async () => {
		const store = makeStore();
		const session = await store.open("a");
		const { registrationId } = session.state.creds;
		await session.saveCreds();
		await session.close();

		const reopened = await store.open("a");
		expect(reopened.state.creds.registrationId).toBe(registrationId);
		expect(
			Buffer.from(reopened.state.creds.noiseKey.private).equals(
				Buffer.from(session.state.creds.noiseKey.private),
			),
		).toBe(true);
		await reopened.close();
	});

	it("lists the ids of message secrets, so a cleared chat can drop them", async () => {
		const store = makeStore();
		const session = await store.open("a");
		const secret = { secret: new Uint8Array(32).fill(7), timestampS: 1 };
		await session.state.keys.set({
			"message-secret": { "chat:me:1": secret, "chat:me:2": secret },
		});
		const ids: string[] = [];
		for await (const id of session.state.keys.listIds?.("message-secret") ??
			[]) {
			ids.push(id);
		}
		expect(ids.sort()).toEqual(["chat:me:1", "chat:me:2"]);
		const { "chat:me:1": stored } = await session.state.keys.get(
			"message-secret",
			["chat:me:1"],
		);
		expect(
			Buffer.from(stored?.secret ?? []).equals(Buffer.from(secret.secret)),
		).toBe(true);
		await session.close();
	});

	it("keeps sessions apart and forgets a removed one", async () => {
		const store = makeStore();
		const a = await store.open("a");
		const b = await store.open("b");
		await a.state.keys.set({ "device-list": { u: ["1"] } });
		await a.saveCreds();
		expect(await b.state.keys.get("device-list", ["u"])).toEqual({});
		await b.close();

		await store.remove("a");
		const fresh = await store.open("a");
		expect(fresh.state.creds.registrationId).not.toBe(
			a.state.creds.registrationId,
		);
		expect(await fresh.state.keys.get("device-list", ["u"])).toEqual({});
		await fresh.close();
	});
});

describe("SqliteAuthStore", () => {
	// Node 20 has no `node:sqlite`; the package supports it, the driver does not.
	it.skipIf(!isBuiltin("node:sqlite"))(
		"runs on node:sqlite, and better-sqlite3 reads what it wrote",
		async () => {
			const builtIn = new SqliteAuthStore({ dir, driver: "node:sqlite" });
			const session = await builtIn.open("a");
			session.state.creds.me = { id: "5511999998888:1@s.whatsapp.net" };
			await session.saveCreds();
			await session.close();

			const reopened = await new SqliteAuthStore({
				dir,
				driver: "better-sqlite3",
			}).open("a");
			expect(reopened.state.creds.me?.id).toBe(
				"5511999998888:1@s.whatsapp.net",
			);
			await reopened.close();
		},
	);

	it("deletes the database and its WAL files on remove", async () => {
		const store = new SqliteAuthStore({ dir });
		const session = await store.open("a");
		await session.saveCreds();
		await store.remove("a");
		expect(await readdir(dir)).toEqual([]);
	});
});

describe("importLegacySession", () => {
	async function pairedLegacyFolder(): Promise<string> {
		const legacyDir = join(dir, "session-a");
		const legacy = await useMultiFileAuthState(legacyDir);
		legacy.state.creds.me = { id: "5511999998888:1@s.whatsapp.net" };
		await legacy.saveCreds();
		await legacy.state.keys.set({
			"pre-key": { "1": legacy.state.creds.noiseKey },
		});
		return legacyDir;
	}

	it("copies a paired folder into an empty store and persists it", async () => {
		const legacyDir = await pairedLegacyFolder();
		const store = new MemoryAuthStore();
		const session = await store.open("a");

		const result = await importLegacySession(legacyDir, session);

		expect(result).toMatchObject({ imported: true, verified: true });
		const reopened = await store.open("a");
		expect(reopened.state.creds.me?.id).toBe("5511999998888:1@s.whatsapp.net");
		expect(
			Object.keys(await reopened.state.keys.get("pre-key", ["1"])),
		).toEqual(["1"]);
	});

	it("leaves a store that is already paired alone", async () => {
		const legacyDir = await pairedLegacyFolder();
		const session = await new MemoryAuthStore().open("a");
		session.state.creds.me = { id: "5511000000000:2@s.whatsapp.net" };

		expect(await importLegacySession(legacyDir, session)).toEqual({
			imported: false,
		});
		expect(session.state.creds.me.id).toBe("5511000000000:2@s.whatsapp.net");
	});

	it("does nothing without a legacy folder", async () => {
		const session = await new MemoryAuthStore().open("a");
		expect(await importLegacySession(join(dir, "missing"), session)).toEqual({
			imported: false,
		});
	});
});
