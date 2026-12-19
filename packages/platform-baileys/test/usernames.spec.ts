import type { WASocket } from "baileys";
import { describe, expect, it, vi } from "vitest";
import { BaileysAdapter } from "../src/adapter.js";
import {
	BaileysContact,
	BaileysMessage,
	validateUsername,
} from "../src/structures/index.js";

function adapterWith(socket: Partial<WASocket>): BaileysAdapter {
	const adapter = new BaileysAdapter({}, "shop");
	vi.spyOn(adapter, "socket", "get").mockReturnValue(socket as WASocket);
	return adapter;
}

describe("usernames", () => {
	it("resolves a username to the canonical id behind it", async () => {
		const resolveUsername = vi
			.fn()
			.mockResolvedValueOnce({ lid: "123@lid", username: "ana" })
			.mockResolvedValueOnce({ keyRequired: true })
			.mockResolvedValueOnce(null);
		const adapter = adapterWith({ resolveUsername });
		expect(await adapter.resolveUsername("ana", "1234")).toEqual({
			id: "123@lid",
			username: "ana",
		});
		expect(resolveUsername).toHaveBeenCalledWith("ana", { key: "1234" });
		expect(await adapter.resolveUsername("bia")).toEqual({ keyRequired: true });
		expect(await adapter.resolveUsername("nobody")).toBeUndefined();
	});

	it("asks for contacts' usernames by canonical id", async () => {
		const fetchUsernames = vi.fn().mockResolvedValue([
			{ id: "5511999999999@s.whatsapp.net", username: "ana" },
			{ id: "123@lid", username: null },
		]);
		const found = await adapterWith({ fetchUsernames }).getUsernames(
			"5511999999999@user",
			"123@lid",
		);
		expect(fetchUsernames).toHaveBeenCalledWith(
			"5511999999999@s.whatsapp.net",
			"123@lid",
		);
		expect(found).toEqual([
			{ id: "5511999999999@user", username: "ana" },
			{ id: "123@lid", username: null },
		]);
	});

	it("shows a contact's username", () => {
		const contact = new BaileysContact(
			{ id: "123@lid", username: "ana" },
			{} as never,
		);
		expect(contact.username).toBe("ana");
	});

	it("puts a learned username on the contact until it is removed", async () => {
		const adapter = adapterWith({
			signalRepository: {
				lidMapping: {
					getPNForLID: async () => "5511999999999@s.whatsapp.net",
				},
			},
		} as unknown as Partial<WASocket>);
		const learn = (contacts: unknown[]) =>
			(
				adapter as unknown as { learnUsernames(contacts: unknown[]): void }
			).learnUsernames(contacts);
		learn([{ id: "123@lid", username: "ana" }]);
		expect((await adapter.getContact("123@lid"))?.username).toBe("ana");
		learn([{ id: "123@lid", notify: "Ana" }]);
		expect((await adapter.getContact("123@lid"))?.username).toBe("ana");
		learn([{ id: "123@lid", username: undefined }]);
		expect((await adapter.getContact("123@lid"))?.username).toBeUndefined();
	});

	it("reads the sender's username off a message", () => {
		const sender = (key: object) =>
			new BaileysMessage({ key } as never, {} as never).senderUsername;
		const remoteJid = "123@lid";
		expect(sender({ remoteJid, remoteJidUsername: "ana" })).toBe("ana");
		expect(
			sender({ remoteJid, remoteJidUsername: "ana", fromMe: true }),
		).toBeUndefined();
		expect(
			sender({
				remoteJid: "1@g.us",
				participant: remoteJid,
				participantUsername: "bia",
			}),
		).toBe("bia");
	});

	it("names the rule a username breaks", () => {
		expect(validateUsername("ana.silva")).toBeUndefined();
		expect(validateUsername("a")).toBe("INVALID_LENGTH");
	});
});
