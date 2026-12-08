import { createHash } from "node:crypto";
import type {
	AnyMessageContent,
	MiscMessageGenerationOptions,
	WAMessage,
	WAMessageAssociationType,
} from "@whiskeysockets/baileys";
import type { NestWhatsMedia } from "nestwhats";
import { toSendContent } from "./media.js";
import { type BaileysMessage, sendAndWrap } from "./message.js";
import type { BaileysSocketHandle } from "./socket-handle.js";

/** One option of an image poll: its label and the picture that shows it. */
export interface ImagePollOption {
	name: string;
	image: NestWhatsMedia;
}

export interface ImagePoll {
	name: string;
	options: ImagePollOption[];
	/** How many options one person may pick. Defaults to 1. */
	selectableCount?: number;
}

const isImage = (media: NestWhatsMedia): boolean =>
	media.mimetype.startsWith("image/");
const isVideo = (media: NestWhatsMedia): boolean =>
	media.mimetype.startsWith("video/");

function associated(
	media: NestWhatsMedia,
	type: WAMessageAssociationType,
	parent: WAMessage,
): AnyMessageContent {
	return {
		...toSendContent(media),
		association: { type, parent },
	} as AnyMessageContent;
}

/**
 * Sends `media` as usual, then `hd` as its full-resolution copy: recipients
 * see the first at once and can switch to the HD one. Both must be the same
 * kind, image or video; making the smaller copy is the caller's job.
 */
export async function sendHdMedia(
	handle: BaileysSocketHandle,
	jid: string,
	media: NestWhatsMedia,
	hd: NestWhatsMedia,
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage> {
	const sameKind =
		(isImage(media) && isImage(hd)) || (isVideo(media) && isVideo(hd));
	if (!sameKind) {
		throw new Error(
			"[NestWhats] An HD copy needs an image with an image, or a video with a video",
		);
	}
	const sent = await sendAndWrap(handle, jid, toSendContent(media), options);
	await sendAndWrap(handle, jid, associated(hd, "HD", sent.raw));
	return sent;
}

/**
 * Sends images and videos grouped as one album. Returns the album message
 * first, then each item in order.
 */
export async function sendAlbum(
	handle: BaileysSocketHandle,
	jid: string,
	items: NestWhatsMedia[],
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage[]> {
	if (items.length < 2) {
		throw new Error("[NestWhats] An album needs at least two items");
	}
	if (!items.every((item) => isImage(item) || isVideo(item))) {
		throw new Error("[NestWhats] An album holds only images and videos");
	}
	const album = await sendAndWrap(
		handle,
		jid,
		{
			album: {
				expectedImageCount: items.filter(isImage).length,
				expectedVideoCount: items.filter(isVideo).length,
			},
		},
		options,
	);
	const sent = [album];
	for (const item of items) {
		sent.push(
			await sendAndWrap(
				handle,
				jid,
				associated(item, "MEDIA_ALBUM", album.raw),
			),
		);
	}
	return sent;
}

/**
 * A poll whose options are pictures. WhatsApp matches each picture to its
 * option by the SHA-256 of the file, so the images go out after the poll,
 * captioned with the option they illustrate.
 */
export async function sendImagePoll(
	handle: BaileysSocketHandle,
	jid: string,
	poll: ImagePoll,
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage> {
	if (!poll.options.every((option) => isImage(option.image))) {
		throw new Error("[NestWhats] Every image poll option needs an image");
	}
	const sent = await sendAndWrap(
		handle,
		jid,
		{
			poll: {
				name: poll.name,
				values: poll.options.map((option) => option.name),
				selectableCount: poll.selectableCount ?? 1,
				contentType: "IMAGE",
				optionImageHashes: poll.options.map((option) =>
					createHash("sha256").update(option.image.data).digest(),
				),
			},
		},
		options,
	);
	for (const option of poll.options) {
		await sendAndWrap(
			handle,
			jid,
			associated(
				{ ...option.image, caption: option.name },
				"MEDIA_POLL",
				sent.raw,
			),
		);
	}
	return sent;
}
