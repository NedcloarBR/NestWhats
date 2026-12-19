import type { MiscMessageGenerationOptions } from "baileys";
import type { NestWhatsMedia } from "nestwhats";
import { type BaileysMessage, sendAndWrap } from "./message.js";
import type { BaileysSocketHandle } from "./socket-handle.js";

export interface StickerOptions {
	/** Played with the sticker: Ogg Opus or MP4/M4A, at most 1 MB and 30 seconds. */
	sound?: NestWhatsMedia;
	/** Read from the WebP file when omitted. */
	isAnimated?: boolean;
}

export interface StickerPackSticker {
	/** WebP, at most 1 MB. Other images are converted when `sharp` is installed. */
	image: NestWhatsMedia;
	/** What the sticker stands for; a pack carries at most 180 in total. */
	emojis?: string[];
	/** Text for screen readers. */
	accessibilityLabel?: string;
}

export interface StickerPack {
	name: string;
	publisher: string;
	/** The pack's tray icon; needs `sharp` or `jimp` unless it is a PNG. */
	cover: NestWhatsMedia;
	/** 1 to 60. */
	stickers: StickerPackSticker[];
	description?: string;
	/** Letters, digits, `.`, `_` and `-`; random when omitted. */
	packId?: string;
}

const MAX_PACK_STICKERS = 60;

/** Sends a sticker, with a sound when one is given. */
export function sendSticker(
	handle: BaileysSocketHandle,
	jid: string,
	sticker: NestWhatsMedia,
	{ sound, isAnimated }: StickerOptions = {},
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage> {
	return sendAndWrap(
		handle,
		jid,
		{ sticker: sticker.data, isAnimated, sound: sound?.data },
		options,
	);
}

/** Sends a pack recipients open and save as one, rather than sticker by sticker. */
export function sendStickerPack(
	handle: BaileysSocketHandle,
	jid: string,
	pack: StickerPack,
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage> {
	const count = pack.stickers.length;
	if (count < 1 || count > MAX_PACK_STICKERS) {
		throw new Error(
			`[NestWhats] A sticker pack holds 1 to ${MAX_PACK_STICKERS} stickers, got ${count}`,
		);
	}
	return sendAndWrap(
		handle,
		jid,
		{
			stickerPack: {
				name: pack.name,
				publisher: pack.publisher,
				cover: pack.cover.data,
				description: pack.description,
				packId: pack.packId,
				stickers: pack.stickers.map(
					({ image, emojis, accessibilityLabel }) => ({
						data: image.data,
						emojis,
						accessibilityLabel,
					}),
				),
			},
		},
		options,
	);
}
