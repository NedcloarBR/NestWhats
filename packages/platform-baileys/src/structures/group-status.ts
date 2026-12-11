import type { NestWhatsMessageContent } from "nestwhats";
import { toSendContent } from "./media.js";
import { type BaileysMessage, sendAndWrap } from "./message.js";
import type { BaileysSocketHandle } from "./socket-handle.js";

export interface GroupStatusOptions {
	/** Background of a text status, as `#rrggbb`. */
	backgroundColor?: string;
	/** Font of a text status, as WhatsApp numbers them. */
	font?: number;
}

/**
 * Posts a status only the group's members see, for 24 hours. Text, images,
 * videos and voice notes work.
 *
 * WhatsApp Web receives group statuses but does not post them, so Baileys
 * builds the post from what WhatsApp Web accepts: test it with your own
 * groups before relying on it.
 */
export function postGroupStatus(
	handle: BaileysSocketHandle,
	groupJid: string,
	content: NestWhatsMessageContent,
	options: GroupStatusOptions = {},
): Promise<BaileysMessage> {
	return sendAndWrap(handle, groupJid, toSendContent(content), {
		groupStatus: true,
		backgroundColor: options.backgroundColor,
		font: options.font,
	});
}
