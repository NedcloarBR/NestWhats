import type {
	InteractiveMessageOptions,
	InteractiveResponse,
	ListOptions,
	MiscMessageGenerationOptions,
	ReplyButtonsOptions,
} from "@whiskeysockets/baileys";
import { type BaileysMessage, sendAndWrap } from "./message.js";
import type { BaileysSocketHandle } from "./socket-handle.js";

export type {
	InteractiveMessageOptions,
	InteractiveResponse,
	ListOptions,
	NativeFlowButton,
	ReplyButtonsOptions,
} from "@whiskeysockets/baileys";

/**
 * Native flow buttons or a carousel: quick replies (up to 10) or
 * call-to-action buttons (up to 3), never both in one message.
 *
 * WhatsApp built these for business accounts. WhatsApp Web renders them from
 * any sender; the phone apps may disable or hide them, so test with the
 * clients your users have.
 */
export function sendInteractive(
	handle: BaileysSocketHandle,
	jid: string,
	interactive: InteractiveMessageOptions,
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage> {
	return sendAndWrap(handle, jid, { interactive }, options);
}

/** A single-select list the recipient opens with a button. */
export function sendList(
	handle: BaileysSocketHandle,
	jid: string,
	list: ListOptions,
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage> {
	return sendAndWrap(handle, jid, { list }, options);
}

/** The older reply buttons; prefer quick replies through {@link sendInteractive}. */
export function sendReplyButtons(
	handle: BaileysSocketHandle,
	jid: string,
	replyButtons: ReplyButtonsOptions,
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage> {
	return sendAndWrap(handle, jid, { replyButtons }, options);
}

/**
 * Someone tapped a button, a list row or a native flow. The reply is also an
 * ordinary message, so it still arrives as `messageUpsert`; this is the same
 * message with the answer already read out of it.
 */
export interface BaileysInteractiveReply {
	/** The answer, in Baileys' one shape for every kind of interactive reply. */
	response: InteractiveResponse;
	/** The reply message itself. */
	message: BaileysMessage;
}
