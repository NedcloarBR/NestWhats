import type { AnyMessageContent, WAMessage } from "baileys";
import type { NestWhatsMedia } from "nestwhats";
import { describe, expect, it } from "vitest";
import {
	type BaileysSocketHandle,
	sendSticker,
	sendStickerPack,
} from "../src/structures/index.js";

function fakeHandle() {
	const sent: AnyMessageContent[] = [];
	const handle = {
		socket: {
			sendMessage: async (jid: string, content: AnyMessageContent) => {
				sent.push(content);
				return {
					key: { id: "m1", remoteJid: jid, fromMe: true },
					message: {},
				} satisfies WAMessage;
			},
		},
		remember: () => {},
	} as unknown as BaileysSocketHandle;
	return { handle, sent };
}

const media = (mimetype: string, byte = 1): NestWhatsMedia => ({
	data: Buffer.from([byte]),
	mimetype,
});

describe("stickers", () => {
	it("sends a sticker with its sound", async () => {
		const { handle, sent } = fakeHandle();
		const sticker = media("image/webp");
		const sound = media("audio/ogg", 2);
		await sendSticker(handle, "1@s.whatsapp.net", sticker, { sound });
		expect(sent[0]).toEqual({
			sticker: sticker.data,
			isAnimated: undefined,
			sound: sound.data,
		});
	});

	it("sends a pack with each sticker's emojis", async () => {
		const { handle, sent } = fakeHandle();
		const cover = media("image/png");
		const cat = media("image/webp", 3);
		await sendStickerPack(handle, "1@s.whatsapp.net", {
			name: "Cats",
			publisher: "Me",
			cover,
			stickers: [{ image: cat, emojis: ["😺"] }],
		});
		expect(sent[0]).toMatchObject({
			stickerPack: {
				name: "Cats",
				publisher: "Me",
				cover: cover.data,
				stickers: [{ data: cat.data, emojis: ["😺"] }],
			},
		});
	});

	it("refuses an empty pack and one over 60", () => {
		const { handle } = fakeHandle();
		const pack = (count: number) => ({
			name: "P",
			publisher: "Me",
			cover: media("image/png"),
			stickers: Array.from({ length: count }, () => ({
				image: media("image/webp"),
			})),
		});
		expect(() => sendStickerPack(handle, "1@s.whatsapp.net", pack(0))).toThrow(
			"1 to 60",
		);
		expect(() => sendStickerPack(handle, "1@s.whatsapp.net", pack(61))).toThrow(
			"got 61",
		);
	});
});
