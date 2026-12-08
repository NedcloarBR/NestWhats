import type { WAMessage } from "@whiskeysockets/baileys";
import { describe, expect, it } from "vitest";
import { MessageCache } from "../src/message-cache.js";

const message = (id: string, fromMe: boolean): WAMessage => ({
	key: { id, remoteJid: "5511999998888@s.whatsapp.net", fromMe },
	message: { conversation: id },
});

describe("MessageCache.content", () => {
	it("answers a retry receipt only with a message this account sent", () => {
		const cache = new MessageCache();
		cache.remember(message("sent", true));
		cache.remember(message("received", false));

		expect(cache.content({ id: "sent", fromMe: true })).toEqual({
			conversation: "sent",
		});
		// A forged retry receipt asks for a received message as if it were ours.
		expect(cache.content({ id: "received", fromMe: true })).toBeUndefined();
	});

	it("still serves a received message to a lookup that says so", () => {
		const cache = new MessageCache();
		cache.remember(message("poll", false));
		expect(cache.content({ id: "poll", fromMe: false })).toEqual({
			conversation: "poll",
		});
	});
});
