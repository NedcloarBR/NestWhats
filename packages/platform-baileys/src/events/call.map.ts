import type { WACallEvent, WACallUpdateType } from "@whiskeysockets/baileys";
import { type NestWhatsCall, NestWhatsCallStatus } from "nestwhats";
import { toCanonicalJid } from "../structures/jid.js";

/**
 * Baileys' call updates that mean something to an application. `preaccept`,
 * `transport` and `relaylatency` are signalling between devices, not states a
 * handler acts on, so they are not forwarded as `callUpdate`.
 */
const CALL_STATUS: Partial<Record<WACallUpdateType, NestWhatsCallStatus>> = {
	offer: NestWhatsCallStatus.Offer,
	ringing: NestWhatsCallStatus.Ringing,
	accept: NestWhatsCallStatus.Accepted,
	reject: NestWhatsCallStatus.Rejected,
	timeout: NestWhatsCallStatus.Timeout,
	terminate: NestWhatsCallStatus.Ended,
};

export function toNestWhatsCall(call: WACallEvent): NestWhatsCall | undefined {
	const status = CALL_STATUS[call.status];
	if (!status) return undefined;
	return {
		id: call.id,
		status,
		from: toCanonicalJid(call.from),
		groupId: call.groupJid ? toCanonicalJid(call.groupJid) : undefined,
		isGroup: call.isGroup ?? !!call.groupJid,
		isVideo: call.isVideo ?? false,
		callerPhone: call.callerPn ? toCanonicalJid(call.callerPn) : undefined,
		timestamp: call.date.getTime(),
	};
}
