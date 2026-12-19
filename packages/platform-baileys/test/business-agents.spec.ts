import type { WASocket } from "baileys";
import { describe, expect, it, vi } from "vitest";
import { BaileysAdapter } from "../src/adapter.js";
import { BAILEYS_EVENTS } from "../src/events/event-names.js";

function adapterWith(socket: Partial<WASocket>): BaileysAdapter {
	const adapter = new BaileysAdapter({}, "shop");
	vi.spyOn(adapter, "socket", "get").mockReturnValue(socket as WASocket);
	return adapter;
}

describe("business chat assignment", () => {
	it("assigns and unassigns chats by canonical id", async () => {
		const assignChat = vi.fn().mockResolvedValue(undefined);
		const unassignChat = vi.fn().mockResolvedValue(undefined);
		const adapter = adapterWith({ assignChat, unassignChat });
		await adapter.assignChat("5511999999999@user", "agent-1");
		await adapter.unassignChat("5511999999999@user");
		expect(assignChat).toHaveBeenCalledWith(
			"5511999999999@s.whatsapp.net",
			"agent-1",
		);
		expect(unassignChat).toHaveBeenCalledWith("5511999999999@s.whatsapp.net");
	});

	it("lists an agent's chats as canonical ids", async () => {
		const getAssignedChats = vi
			.fn()
			.mockResolvedValue(["5511999999999@s.whatsapp.net", "1@g.us"]);
		expect(
			await adapterWith({ getAssignedChats }).getAssignedChats("agent-1"),
		).toEqual(["5511999999999@user", "1@group"]);
	});

	it("forwards the agent and assignment events", () => {
		expect(BAILEYS_EVENTS).toEqual(
			expect.arrayContaining(["agent.update", "chat-assignment.update"]),
		);
	});
});
