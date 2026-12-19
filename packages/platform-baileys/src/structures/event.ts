import { type MiscMessageGenerationOptions, proto } from "baileys";
import { type BaileysMessage, sendAndWrap } from "./message.js";
import type { BaileysSocketHandle } from "./socket-handle.js";

/** A WhatsApp event: an invitation people answer going, not going or maybe. */
export interface BaileysEventInvite {
	name: string;
	description?: string;
	startsAt: Date;
	endsAt?: Date;
	location?: { latitude: number; longitude: number; name?: string };
	/** Attaches a WhatsApp call link of this kind to the event. */
	call?: "audio" | "video";
	/** Whether people may say they bring guests. */
	allowExtraGuests?: boolean;
}

export type BaileysEventAnswer = "going" | "notGoing" | "maybe";

/** One person's answer to an event, in NestWhats' canonical ids. */
export interface BaileysEventResponse {
	/** Platform id of the event message. */
	messageId: string;
	/** Chat the event is in. */
	chatId: string;
	responderId: string;
	/** Replaces any earlier answer from the same person. */
	answer: BaileysEventAnswer;
	/** Guests the responder brings along, when the event allows them. */
	extraGuests: number;
}

const { EventResponseType } = proto.Message.EventResponseMessage;

const ANSWERS: ReadonlyMap<number, BaileysEventAnswer> = new Map([
	[EventResponseType.GOING, "going"],
	[EventResponseType.NOT_GOING, "notGoing"],
	[EventResponseType.MAYBE, "maybe"],
]);

export function toEventAnswer(
	type: number | null | undefined,
): BaileysEventAnswer | undefined {
	return type == null ? undefined : ANSWERS.get(type);
}

export function sendEvent(
	handle: BaileysSocketHandle,
	jid: string,
	event: BaileysEventInvite,
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage> {
	return sendAndWrap(
		handle,
		jid,
		{
			event: {
				name: event.name,
				description: event.description,
				startDate: event.startsAt,
				endDate: event.endsAt,
				location: event.location
					? {
							degreesLatitude: event.location.latitude,
							degreesLongitude: event.location.longitude,
							name: event.location.name,
						}
					: undefined,
				call: event.call,
				extraGuestsAllowed: event.allowExtraGuests,
			},
		},
		options,
	);
}
