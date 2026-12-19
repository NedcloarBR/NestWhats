import type { BaileysEventMap, WAMessage, WASocket } from "baileys";
import { describe, expect, it, vi } from "vitest";
import { BaileysAdapter } from "../src/adapter.js";

function adapterWith(socket: Partial<WASocket>): BaileysAdapter {
	const adapter = new BaileysAdapter({}, "shop");
	vi.spyOn(adapter, "socket", "get").mockReturnValue(socket as WASocket);
	return adapter;
}

const sent = {
	key: { id: "S1", remoteJid: "5511999999999@s.whatsapp.net", fromMe: true },
	message: { conversation: "later" },
} as WAMessage;

describe("scheduled messages", () => {
	it("sends text with the time WhatsApp posts it at", async () => {
		const sendMessage = vi.fn().mockResolvedValue(sent);
		const at = new Date("2027-01-01T12:00:00Z");
		const message = await adapterWith({ sendMessage }).scheduleMessage(
			"5511999999999@user",
			"later",
			at,
		);
		expect(sendMessage).toHaveBeenCalledWith(
			"5511999999999@s.whatsapp.net",
			{ text: "later" },
			{ scheduledTimestamp: at },
		);
		expect(message.id).toBe("S1");
	});

	it("refuses what WhatsApp cannot schedule", async () => {
		const sendMessage = vi.fn();
		await expect(
			adapterWith({ sendMessage }).scheduleMessage(
				"1@user",
				{ data: Buffer.from("x"), mimetype: "audio/ogg" },
				0,
			),
		).rejects.toThrow("not audio/ogg");
		expect(sendMessage).not.toHaveBeenCalled();
	});

	it("cancels one by its id", async () => {
		const unscheduleMessage = vi.fn().mockResolvedValue(undefined);
		await adapterWith({ unscheduleMessage }).unscheduleMessage(
			"120363@group",
			"S1",
		);
		expect(unscheduleMessage).toHaveBeenCalledWith("120363@g.us", {
			remoteJid: "120363@g.us",
			fromMe: true,
			id: "S1",
		});
	});

	it("waits for the posted copy instead of reporting the sealed one", () => {
		const adapter = new BaileysAdapter({}, "shop");
		const upserts: unknown[] = [];
		adapter.on("messageUpsert", (message) => upserts.push(message));
		const upsert = (message: WAMessage) =>
			(
				adapter as unknown as {
					onMessagesUpsert(u: BaileysEventMap["messages.upsert"]): void;
				}
			).onMessagesUpsert({ messages: [message], type: "notify" });
		const key = { id: "S2", remoteJid: "1@s.whatsapp.net", fromMe: false };
		upsert({
			key,
			message: { conditionalRevealMessage: { revealKeyId: "r" } },
		} as WAMessage);
		expect(upserts).toHaveLength(0);
		upsert({ key, message: { conversation: "posted" } } as WAMessage);
		expect(upserts).toHaveLength(1);
	});
});
