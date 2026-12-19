import { proto, type WASocket } from "baileys";
import { describe, expect, it, vi } from "vitest";
import { BaileysAdapter } from "../src/adapter.js";
import { ADAPTER_OWN_EVENTS } from "../src/events/index.js";
import {
	type BaileysSocketHandle,
	sendEvent,
} from "../src/structures/index.js";

const { EventResponseType } = proto.Message.EventResponseMessage;

/** The adapter's private handlers, which the socket's events are bound to. */
interface Handlers {
	onMessagesUpdate(updates: unknown[]): void;
	onMessagesUpsert(upsert: unknown): void;
}

function makeAdapter() {
	const adapter = new BaileysAdapter({}, "shop");
	vi.spyOn(adapter, "user", "get").mockReturnValue({
		id: "5511000000000:3@s.whatsapp.net",
	});
	return { adapter, handlers: adapter as unknown as Handlers };
}

describe("events", () => {
	it("sends an event", async () => {
		const sendMessage = vi.fn().mockResolvedValue({
			key: { id: "E1", remoteJid: "1@g.us", fromMe: true },
		});
		const startsAt = new Date("2027-01-01T09:00:00Z");
		await sendEvent(
			{
				socket: { sendMessage } as unknown as WASocket,
				remember: vi.fn(),
			} as unknown as BaileysSocketHandle,
			"1@g.us",
			{
				name: "Launch",
				startsAt,
				location: { latitude: 1, longitude: 2, name: "HQ" },
				allowExtraGuests: true,
			},
		);
		expect(sendMessage.mock.calls[0]?.[1]).toMatchObject({
			event: {
				name: "Launch",
				startDate: startsAt,
				location: { degreesLatitude: 1, degreesLongitude: 2, name: "HQ" },
				extraGuestsAllowed: true,
			},
		});
	});

	it("reports each answer, with who gave it", () => {
		const { adapter, handlers } = makeAdapter();
		const seen = vi.fn();
		adapter.on("eventResponse", seen);
		const answer = (response: number, fromMe = false) => ({
			key: { id: "E1", remoteJid: "1@g.us", fromMe: true },
			update: {
				eventResponses: [
					{
						eventResponseMessageKey: {
							remoteJid: "1@g.us",
							participant: "5511999999999@s.whatsapp.net",
							fromMe,
						},
						response: { response, extraGuestCount: 2 },
					},
				],
			},
		});
		handlers.onMessagesUpdate([
			answer(EventResponseType.GOING),
			answer(EventResponseType.MAYBE, true),
			answer(EventResponseType.UNKNOWN),
		]);
		expect(seen.mock.calls.map(([response]) => response)).toEqual([
			{
				messageId: "E1",
				chatId: "1@group",
				responderId: "5511999999999@user",
				answer: "going",
				extraGuests: 2,
			},
			expect.objectContaining({
				responderId: "5511000000000@user",
				answer: "maybe",
			}),
		]);
		expect(ADAPTER_OWN_EVENTS).toContain("eventResponse");
	});

	it("does not take an encrypted answer for a message", () => {
		const { adapter, handlers } = makeAdapter();
		const seen = vi.fn();
		adapter.on("messageUpsert", seen);
		handlers.onMessagesUpsert({
			type: "notify",
			messages: [
				{
					key: { id: "R1", remoteJid: "1@g.us", fromMe: false },
					message: { encEventResponseMessage: {} },
				},
			],
		});
		expect(seen).not.toHaveBeenCalled();
	});
});
