import type { WACallEvent } from "@whiskeysockets/baileys";
import { NestWhatsCallStatus } from "nestwhats";
import { describe, expect, it } from "vitest";
import { toNestWhatsCall } from "../src/events/call.map.js";

const call = (overrides: Partial<WACallEvent>): WACallEvent => ({
	chatId: "123@lid",
	from: "123@lid",
	id: "call-1",
	date: new Date(1_700_000_000_000),
	status: "offer",
	offline: false,
	...overrides,
});

describe("toNestWhatsCall", () => {
	it("keeps what Baileys 7.1.1 carries through to a missed call", () => {
		expect(
			toNestWhatsCall(
				call({
					status: "timeout",
					groupJid: "999@g.us",
					isGroup: true,
					isVideo: true,
					callerPn: "5511999998888@s.whatsapp.net",
				}),
			),
		).toEqual({
			id: "call-1",
			status: NestWhatsCallStatus.Timeout,
			from: "123@lid",
			groupId: "999@group",
			isGroup: true,
			isVideo: true,
			callerPhone: "5511999998888@user",
			timestamp: 1_700_000_000_000,
		});
	});

	it("drops the signalling updates no handler acts on", () => {
		expect(toNestWhatsCall(call({ status: "preaccept" }))).toBeUndefined();
		expect(toNestWhatsCall(call({ status: "relaylatency" }))).toBeUndefined();
	});

	it("treats a call with a group id as a group call", () => {
		expect(toNestWhatsCall(call({ groupJid: "999@g.us" }))?.isGroup).toBe(true);
	});
});
