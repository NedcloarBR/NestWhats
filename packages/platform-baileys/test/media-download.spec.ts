import { Agent } from "node:https";
import type { WAMessage } from "baileys";
import { describe, expect, it, vi } from "vitest";
import {
	BaileysMessage,
	type BaileysSocketHandle,
} from "../src/structures/index.js";

const download = vi.hoisted(() => vi.fn());
vi.mock("baileys", async (importOriginal) => ({
	...(await importOriginal<typeof import("baileys")>()),
	downloadMediaMessage: download,
}));

const raw = {
	key: { id: "M1", remoteJid: "1@s.whatsapp.net", fromMe: false },
	message: { imageMessage: { mimetype: "image/jpeg" } },
} as WAMessage;

function handle(fetchAgent?: Agent): BaileysSocketHandle {
	return {
		socket: { updateMediaMessage: vi.fn() },
		baileysLogger: undefined,
		fetchAgent,
	} as unknown as BaileysSocketHandle;
}

describe("media downloads", () => {
	it("go through the socket's proxy agent", async () => {
		const agent = new Agent();
		download.mockResolvedValue(Buffer.from("img"));
		await new BaileysMessage(raw, handle(agent)).downloadMedia();
		download.mockResolvedValue({});
		await new BaileysMessage(raw, handle(agent)).downloadMediaStream();
		expect(download.mock.calls.map((call) => call[2])).toEqual([
			{ agent },
			{ agent },
		]);
	});

	it("hand a sticker pack back as a ZIP", async () => {
		download.mockResolvedValue(Buffer.from("zip"));
		const message = new BaileysMessage(
			{
				...raw,
				message: { stickerPackMessage: { name: "Cats" } },
			} as WAMessage,
			handle(),
		);
		expect(message.hasMedia).toBe(true);
		expect(await message.downloadMedia()).toMatchObject({
			mimetype: "application/zip",
			filename: "Cats.zip",
		});
	});
});
