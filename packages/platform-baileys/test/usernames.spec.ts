import type { WASocket } from "baileys";
import { describe, expect, it, vi } from "vitest";
import { BaileysAdapter } from "../src/adapter.js";
import { BaileysContact } from "../src/structures/index.js";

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
});
