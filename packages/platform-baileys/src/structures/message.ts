import {
	type AnyMessageContent,
	areJidsSameUser,
	type Contact,
	downloadMediaMessage,
	generateMessageIDV2,
	getContentType,
	getInteractiveResponse,
	getStatusMention,
	type InteractiveResponse,
	isGroupStatusMessage,
	isJidStatusBroadcast,
	isLidUser,
	isPnUser,
	jidNormalizedUser,
	type MiscMessageGenerationOptions,
	normalizeMessageContent,
	proto,
	type WAMessage,
	type WAMessageKey,
} from "baileys";
import {
	type NestWhatsMedia,
	type NestWhatsMediaStream,
	type NestWhatsMessage,
	type NestWhatsMessageContent,
	NestWhatsMessageType,
} from "nestwhats";
import { BaileysChat } from "./chat.js";
import { BaileysContact } from "./contact.js";
import { toCanonicalJid, toNativeJid } from "./jid.js";
import {
	findMediaContent,
	mediaMetadata,
	mediaSize,
	toNestWhatsMedia,
	toSendContent,
} from "./media.js";
import { MESSAGE_TYPE_MAP } from "./message-type.map.js";
import type { BaileysSocketHandle } from "./socket-handle.js";
import { toMillis } from "./timestamp.js";

/** WhatsApp stops accepting an edit about fifteen minutes after sending. */
const EDIT_WINDOW_MS = 15 * 60_000;

/** Media kinds whose caption WhatsApp lets you edit. Audio and stickers have none. */
const CAPTION_KINDS = new Set<keyof proto.IMessage>([
	"imageMessage",
	"videoMessage",
	"documentMessage",
]);

/**
 * Sends through the handle's socket and wraps the answer.
 *
 * Baileys types `sendMessage` as possibly answering nothing; it does so when
 * the content generated no message at all, which for the shapes sent here
 * would be a bug rather than an outcome, so it is an error.
 */
export async function sendAndWrap(
	handle: BaileysSocketHandle,
	jid: string,
	content: AnyMessageContent,
	options?: MiscMessageGenerationOptions,
): Promise<BaileysMessage> {
	const sent = await handle.socket.sendMessage(jid, content, options);
	if (!sent) {
		throw new Error(
			`[NestWhats] Baileys did not return the message sent to ${jid}`,
		);
	}
	handle.remember(sent);
	return new BaileysMessage(sent, handle);
}

/**
 * Baileys message.
 *
 * The properties below are the portable contract every adapter honours.
 * Everything Baileys exposes — `pushName`, `messageStubType`, `userReceipt`,
 * and whatever a future release adds — is on `raw`, fully typed as
 * `WAMessage`.
 */
export class BaileysMessage implements NestWhatsMessage<WAMessage> {
	public constructor(
		public readonly raw: WAMessage,
		private readonly handle: BaileysSocketHandle,
	) {}

	/** The content with ephemeral / view-once / edited wrappers removed. */
	private get content(): proto.IMessage | undefined {
		return normalizeMessageContent(this.raw.message);
	}

	private get contentType(): keyof proto.IMessage | undefined {
		return getContentType(this.content);
	}

	private get contextInfo(): proto.IContextInfo | undefined {
		const type = this.contentType;
		if (!type) return undefined;
		const inner = this.content?.[type];
		return inner && typeof inner === "object" && "contextInfo" in inner
			? (inner.contextInfo ?? undefined)
			: undefined;
	}

	private get nativeJid(): string {
		return this.raw.key.remoteJid ?? "";
	}

	public get id() {
		return this.raw.key.id ?? "";
	}

	public get chatId() {
		return toCanonicalJid(this.nativeJid);
	}

	public get senderId() {
		const { participant, fromMe } = this.raw.key;
		if (participant) return toCanonicalJid(participant);
		if (fromMe) {
			const me = this.handle.user;
			if (me) return toCanonicalJid(jidNormalizedUser(me.id));
		}
		return toCanonicalJid(this.nativeJid);
	}

	/**
	 * The sender's WhatsApp username, when they have one and WhatsApp sent it
	 * with the message. Not set on this account's own messages.
	 */
	public get senderUsername(): string | undefined {
		const { participant, participantUsername, remoteJidUsername, fromMe } =
			this.raw.key;
		if (participant) return participantUsername ?? undefined;
		return fromMe ? undefined : (remoteJidUsername ?? undefined);
	}

	public get fromMe() {
		return !!this.raw.key.fromMe;
	}

	public get body() {
		const content = this.content;
		if (!content) return "";
		return (
			content.conversation ??
			content.extendedTextMessage?.text ??
			content.imageMessage?.caption ??
			content.videoMessage?.caption ??
			content.documentMessage?.caption ??
			""
		);
	}

	public get type() {
		const type = this.contentType;
		if (!type) return NestWhatsMessageType.Unknown;
		if (type === "protocolMessage") {
			return this.content?.protocolMessage?.type ===
				proto.Message.ProtocolMessage.Type.REVOKE
				? NestWhatsMessageType.Revoked
				: NestWhatsMessageType.Unknown;
		}
		if (type === "audioMessage" && this.content?.audioMessage?.ptt) {
			return NestWhatsMessageType.Voice;
		}
		return MESSAGE_TYPE_MAP[type] ?? NestWhatsMessageType.Unknown;
	}

	public get timestamp() {
		return toMillis(this.raw.messageTimestamp);
	}

	public get hasMedia() {
		return findMediaContent(this.raw.message) !== undefined;
	}

	public get isForwarded() {
		const info = this.contextInfo;
		return !!info?.isForwarded || (info?.forwardingScore ?? 0) > 0;
	}

	/** A personal status, or a status posted inside a group. */
	public get isStatus() {
		return isJidStatusBroadcast(this.nativeJid) || this.isGroupStatus;
	}

	/**
	 * A status posted inside a group: `chatId` is the group and `senderId` the
	 * author. Reacting to or deleting it through this message sends the flag
	 * WhatsApp needs; a reply is an ordinary group message quoting it.
	 */
	public get isGroupStatus() {
		return isGroupStatusMessage(this.raw);
	}

	/**
	 * Which kind of status publication this is, when it is one: `personal`,
	 * `group` or `channel`. Unset on ordinary messages, including ones that
	 * quote or mention a status.
	 */
	public get statusKind(): WAMessage["statusKind"] {
		return this.raw.statusKind;
	}

	/**
	 * The answer, when this message replies to buttons, a list or a native
	 * flow — the same shape for every kind.
	 */
	public get interactiveResponse(): InteractiveResponse | undefined {
		return getInteractiveResponse(this.raw);
	}

	/**
	 * The status this message is a mention notice for: someone mentioned this
	 * chat in their status.
	 */
	public get statusMention(): { statusId: string | undefined } | undefined {
		const mention = getStatusMention(this.raw.message);
		return mention ? { statusId: mention.statusId } : undefined;
	}

	/** A group's message history, sent to this account as a new member. */
	public get isGroupHistoryBundle() {
		return !!this.raw.message?.messageHistoryBundle;
	}

	/** Group statuses need their flag on reactions and deletes. */
	private get statusOptions(): MiscMessageGenerationOptions | undefined {
		return this.isGroupStatus ? { groupStatus: true } : undefined;
	}

	public get hasQuotedMessage() {
		return !!this.contextInfo?.quotedMessage;
	}

	public get mentionedIds() {
		return (this.contextInfo?.mentionedJid ?? []).map(toCanonicalJid);
	}

	public async reply(
		content: NestWhatsMessageContent,
	): Promise<BaileysMessage> {
		return sendAndWrap(this.handle, this.nativeJid, toSendContent(content), {
			quoted: this.raw,
		});
	}

	public async downloadMedia(): Promise<NestWhatsMedia | undefined> {
		const media = findMediaContent(this.raw.message);
		if (!media) return undefined;
		// Media expires on WhatsApp's servers; `reuploadRequest` asks the phone
		// for it once, and an old message that is gone there too answers with
		// undefined rather than throwing.
		const data = await downloadMediaMessage(
			this.raw,
			"buffer",
			{ agent: this.handle.fetchAgent },
			{
				logger: this.handle.baileysLogger,
				reuploadRequest: this.handle.socket.updateMediaMessage,
			},
		).catch(() => undefined);
		return data ? toNestWhatsMedia(data, media.content) : undefined;
	}

	/**
	 * Baileys checks the media MAC only once the last byte is in, and reports
	 * a mismatch as an `error` on the stream: keep nothing until it ends.
	 */
	public async downloadMediaStream(): Promise<
		NestWhatsMediaStream | undefined
	> {
		const media = findMediaContent(this.raw.message);
		if (!media) return undefined;
		const stream = await downloadMediaMessage(
			this.raw,
			"stream",
			{ agent: this.handle.fetchAgent },
			{
				logger: this.handle.baileysLogger,
				reuploadRequest: this.handle.socket.updateMediaMessage,
			},
		).catch(() => undefined);
		if (!stream) return undefined;
		const { mimetype, filename } = mediaMetadata(media.content);
		return { stream, mimetype, filename, size: mediaSize(media.content) };
	}

	/** Stars the message for this account, or unstars it. */
	public async star(starred = true): Promise<void> {
		await this.handle.socket.chatModify(
			{
				star: {
					messages: [{ id: this.id, fromMe: this.fromMe }],
					star: starred,
				},
			},
			this.nativeJid,
		);
	}

	/**
	 * Pins the message to the top of the chat, for everyone in it.
	 *
	 * @param durationSeconds - how long it stays pinned; WhatsApp allows 24
	 * hours, 7 days or 30 days, and nothing else.
	 */
	public async pin(
		durationSeconds: 86400 | 604800 | 2592000 = 604800,
	): Promise<void> {
		await this.handle.socket.sendMessage(this.nativeJid, {
			pin: this.raw.key,
			type: proto.PinInChat.Type.PIN_FOR_ALL,
			time: durationSeconds,
		});
	}

	public async unpin(): Promise<void> {
		await this.handle.socket.sendMessage(this.nativeJid, {
			pin: this.raw.key,
			type: proto.PinInChat.Type.UNPIN_FOR_ALL,
		});
	}

	public async react(emoji: string): Promise<void> {
		await this.handle.socket.sendMessage(
			this.nativeJid,
			{ react: { text: emoji, key: this.raw.key } },
			this.statusOptions,
		);
	}

	public async edit(content: string): Promise<BaileysMessage | undefined> {
		// The two refusals that are not failures, answered as the contract says:
		// not this account's message, or past WhatsApp's edit window. Baileys
		// does not check either — the phone would silently ignore the edit.
		if (!this.fromMe) return undefined;
		if (Date.now() - this.timestamp > EDIT_WINDOW_MS) return undefined;

		const type = this.contentType;
		const current = this.content;
		if (!type || !current) return undefined;

		let edited: proto.IMessage;
		if (type === "conversation" || type === "extendedTextMessage") {
			await this.handle.socket.sendMessage(this.nativeJid, {
				text: content,
				edit: this.raw.key,
			});
			edited =
				type === "conversation"
					? { conversation: content }
					: {
							extendedTextMessage: {
								...current.extendedTextMessage,
								text: content,
							},
						};
		} else if (CAPTION_KINDS.has(type)) {
			// A caption edit re-sends the media node with the new caption inside a
			// protocol message, keeping the existing upload; going through
			// `sendMessage` with `edit` would upload the bytes again.
			edited = { [type]: { ...current[type], caption: content } };
			await this.handle.socket.relayMessage(
				this.nativeJid,
				{
					protocolMessage: {
						key: this.raw.key,
						editedMessage: edited,
						timestampMs: Date.now(),
						type: proto.Message.ProtocolMessage.Type.MESSAGE_EDIT,
					},
				},
				{ messageId: generateMessageIDV2(this.handle.user?.id) },
			);
		} else {
			return undefined;
		}

		// What Baileys answers is the protocol envelope, under a new id; what the
		// contract promises is the message as it now reads, under its own.
		return new BaileysMessage({ ...this.raw, message: edited }, this.handle);
	}

	public async forward(chatId: string): Promise<void> {
		await this.handle.socket.sendMessage(toNativeJid(chatId), {
			forward: this.raw,
		});
	}

	public async delete(forEveryone?: boolean): Promise<void> {
		if (forEveryone) {
			await this.handle.socket.sendMessage(
				this.nativeJid,
				{ delete: this.raw.key },
				this.statusOptions,
			);
			return;
		}
		await this.handle.socket.chatModify(
			{
				deleteForMe: {
					deleteMedia: true,
					key: this.raw.key,
					timestamp: Math.floor(this.timestamp / 1000),
				},
			},
			this.nativeJid,
		);
	}

	public async getChat(): Promise<BaileysChat> {
		return BaileysChat.fetch(this.handle, this.nativeJid);
	}

	public async getContact(): Promise<BaileysContact> {
		const { key } = this.raw;
		const me = this.handle.user;
		const sender = key.participant ?? (key.fromMe ? me?.id : key.remoteJid);
		if (!sender) {
			throw new Error(`[NestWhats] Message ${this.id} carries no sender`);
		}
		// Since the LID migration a sender arrives in one addressing form with
		// the other on the `*Alt` field; both are kept so the phone number is
		// known whenever WhatsApp revealed it. A message this account sent in a
		// direct chat names the *peer* on the alt field, not this account.
		const alt = key.participant
			? key.participantAlt
			: key.fromMe
				? me?.lid
				: key.remoteJidAlt;
		const candidates = [sender, alt].filter((id): id is string => !!id);
		const pn = candidates.find((id) => isPnUser(id));
		const lid = candidates.find((id) => isLidUser(id));
		const contact: Contact = {
			id: jidNormalizedUser(sender),
			lid: lid ? jidNormalizedUser(lid) : undefined,
			phoneNumber: pn ? jidNormalizedUser(pn) : undefined,
			notify: key.fromMe ? me?.name : (this.raw.pushName ?? undefined),
		};
		return new BaileysContact(contact, this.handle);
	}

	public async getQuotedMessage(): Promise<BaileysMessage | undefined> {
		const info = this.contextInfo;
		if (!info?.quotedMessage) return undefined;
		// Baileys carries the quoted content and its key, not the original
		// message: the reconstruction has no timestamp (it reads as 0) and no
		// push name, but its key is real, so replying to or reacting on it works.
		const me = this.handle.user;
		const participant = info.participant ?? undefined;
		const fromMe =
			!!me &&
			!!participant &&
			(areJidsSameUser(me.id, participant) ||
				(!!me.lid && areJidsSameUser(me.lid, participant)));
		const key: WAMessageKey = {
			remoteJid: info.remoteJid ?? this.nativeJid,
			id: info.stanzaId,
			participant,
			fromMe,
		};
		return new BaileysMessage(
			{ key, message: info.quotedMessage },
			this.handle,
		);
	}
}
