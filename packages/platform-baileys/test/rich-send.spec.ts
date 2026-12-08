import { createHash } from "node:crypto";
import type { AnyMessageContent, WAMessage } from "@whiskeysockets/baileys";
import type { NestWhatsMedia } from "nestwhats";
import { describe, expect, it } from "vitest";
import type { BaileysSocketHandle } from "../src/structures/index.js";
import {
	sendAlbum,
	sendHdMedia,
	sendImagePoll,
} from "../src/structures/rich-send.js";

function fakeHandle(): {
	handle: BaileysSocketHandle;
	sent: AnyMessageContent[];
} {
	const sent: AnyMessageContent[] = [];
	const socket = {
		sendMessage: async (jid: string, content: AnyMessageContent) => {
			sent.push(content);
			return {
				key: { id: `m${sent.length}`, remoteJid: jid, fromMe: true },
				message: {},
			} satisfies WAMessage;
		},
	};
	const handle = {
		socket,
		user: undefined,
		baileysLogger: undefined,
		chats: undefined,
		remember: () => {},
		lastMessage: () => undefined,
		lastReceived: () => undefined,
		isBlocked: () => undefined,
	} as unknown as BaileysSocketHandle;
	return { handle, sent };
}

const image = (byte: number): NestWhatsMedia => ({
	data: Buffer.from([byte]),
	mimetype: "image/jpeg",
});
const video: NestWhatsMedia = { data: Buffer.from([9]), mimetype: "video/mp4" };
const jid = "5511999998888@s.whatsapp.net";

describe("sendAlbum", () => {
	it("announces the counts, then links every item to the album", async () => {
		const { handle, sent } = fakeHandle();
		const messages = await sendAlbum(handle, jid, [image(1), image(2), video]);

		expect(messages).toHaveLength(4);
		expect(sent[0]).toEqual({
			album: { expectedImageCount: 2, expectedVideoCount: 1 },
		});
		for (const item of sent.slice(1)) {
			expect(item).toMatchObject({
				association: { type: "MEDIA_ALBUM", parent: messages[0].raw },
			});
		}
	});

	it("refuses fewer than two items, or anything but images and videos", async () => {
		const { handle } = fakeHandle();
		await expect(sendAlbum(handle, jid, [image(1)])).rejects.toThrow(/two/);
		await expect(
			sendAlbum(handle, jid, [
				image(1),
				{ data: Buffer.from([0]), mimetype: "application/pdf" },
			]),
		).rejects.toThrow(/images and videos/);
	});
});

describe("sendHdMedia", () => {
	it("sends the HD copy linked to the first one", async () => {
		const { handle, sent } = fakeHandle();
		const first = await sendHdMedia(handle, jid, image(1), image(2));
		expect(sent[1]).toMatchObject({
			association: { type: "HD", parent: first.raw },
		});
	});

	it("refuses mixing an image with a video", async () => {
		const { handle } = fakeHandle();
		await expect(sendHdMedia(handle, jid, image(1), video)).rejects.toThrow();
	});
});

describe("sendImagePoll", () => {
	it("hashes each picture and captions it with its option", async () => {
		const { handle, sent } = fakeHandle();
		const poll = await sendImagePoll(handle, jid, {
			name: "Lunch?",
			options: [
				{ name: "Pizza", image: image(1) },
				{ name: "Sushi", image: image(2) },
			],
		});

		expect(sent[0]).toMatchObject({
			poll: {
				name: "Lunch?",
				values: ["Pizza", "Sushi"],
				contentType: "IMAGE",
				optionImageHashes: [
					createHash("sha256")
						.update(Buffer.from([1]))
						.digest(),
					createHash("sha256")
						.update(Buffer.from([2]))
						.digest(),
				],
			},
		});
		expect(sent[2]).toMatchObject({
			caption: "Sushi",
			association: { type: "MEDIA_POLL", parent: poll.raw },
		});
	});
});
