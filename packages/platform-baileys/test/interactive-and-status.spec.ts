import type {
	AnyMessageContent,
	MiscMessageGenerationOptions,
	WAMessage,
} from "@whiskeysockets/baileys";
import { describe, expect, it } from "vitest";
import {
	BaileysMessage,
	type BaileysSocketHandle,
	postGroupStatus,
	sendInteractive,
	sendList,
} from "../src/structures/index.js";

interface Sent {
	jid: string;
	content: AnyMessageContent;
	options?: MiscMessageGenerationOptions;
}

function fakeHandle(): { handle: BaileysSocketHandle; sent: Sent[] } {
	const sent: Sent[] = [];
	const socket = {
		sendMessage: async (
			jid: string,
			content: AnyMessageContent,
			options?: MiscMessageGenerationOptions,
		) => {
			sent.push({ jid, content, options });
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

const group = "120363000000000000@g.us";
const author = "5511999998888@s.whatsapp.net";

describe("interactive messages", () => {
	it("sends native flow buttons and lists as Baileys builds them", async () => {
		const { handle, sent } = fakeHandle();
		const nativeFlow = {
			buttons: [{ type: "quick_reply" as const, id: "s", text: "Small" }],
		};
		await sendInteractive(handle, author, { body: "Pick", nativeFlow });
		const list = {
			body: "Choose",
			buttonText: "Open",
			sections: [{ title: "Hot", rows: [{ id: "tea", title: "Tea" }] }],
		};
		await sendList(handle, author, list);

		expect(sent.map((s) => s.content)).toEqual([
			{ interactive: { body: "Pick", nativeFlow } },
			{ list },
		]);
	});

	it("reads the answer out of a reply", () => {
		const { handle } = fakeHandle();
		const reply = new BaileysMessage(
			{
				key: { id: "r1", remoteJid: author, fromMe: false },
				message: {
					listResponseMessage: {
						title: "Tea",
						singleSelectReply: { selectedRowId: "tea" },
					},
				},
			},
			handle,
		);
		expect(reply.interactiveResponse).toMatchObject({
			type: "list",
			id: "tea",
		});
	});
});

describe("group statuses", () => {
	it("posts with the group status flag and the text style", async () => {
		const { handle, sent } = fakeHandle();
		await postGroupStatus(handle, group, "Meeting at 3", {
			backgroundColor: "#1d6ef5",
			font: 1,
		});
		expect(sent[0]).toMatchObject({
			jid: group,
			options: { groupStatus: true, backgroundColor: "#1d6ef5", font: 1 },
		});
	});

	it("counts as a status and flags its reactions and deletes", async () => {
		const { handle, sent } = fakeHandle();
		const status = new BaileysMessage(
			{
				key: { id: "s1", remoteJid: group, participant: author, fromMe: false },
				message: {
					groupStatusMessageV2: { message: { conversation: "hello" } },
				},
			},
			handle,
		);
		expect(status.isStatus).toBe(true);
		expect(status.isGroupStatus).toBe(true);
		expect(status.body).toBe("hello");

		await status.react("💚");
		await status.delete(true);
		expect(sent.map((s) => s.options)).toEqual([
			{ groupStatus: true },
			{ groupStatus: true },
		]);
	});

	it("leaves ordinary group messages unflagged", async () => {
		const { handle, sent } = fakeHandle();
		const message = new BaileysMessage(
			{
				key: { id: "g1", remoteJid: group, participant: author, fromMe: false },
				message: { conversation: "hi" },
			},
			handle,
		);
		expect(message.isStatus).toBe(false);
		await message.react("👍");
		expect(sent[0].options).toBeUndefined();
	});
});
