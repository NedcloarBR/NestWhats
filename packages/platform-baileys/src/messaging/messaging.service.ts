import { Injectable } from "@nestjs/common";
import type {
	AnyMessageContent,
	MiscMessageGenerationOptions,
	SendGroupHistoryResult,
	WAMessage,
	WASocket,
} from "baileys";
import type { Call, CallMediaOptions, GroupCallOptions } from "baileys-voip";
import {
	type MessagingOptions,
	type NestWhatsMedia,
	type NestWhatsMessage,
	type NestWhatsMessageContent,
	NestWhatsMessagingService,
} from "nestwhats";
import type {
	BaileysAdapter,
	BaileysPostStatusOptions,
	GroupHistoryOptions,
} from "../adapter.js";
import type { WebAuthnAssertion } from "../passkey/index.js";
import {
	type BaileysBusinessAgent,
	type BaileysCatalogCollection,
	type BaileysCatalogOptions,
	type BaileysCatalogPage,
	type BaileysChat,
	type BaileysContactUsername,
	type BaileysEventInvite,
	type BaileysMessage,
	type BaileysProduct,
	type BaileysProductInput,
	type BaileysResolvedUsername,
	type BaileysUsernameAvailability,
	type BaileysUsernameInfo,
	type GroupStatusOptions,
	type ImagePoll,
	type InteractiveMessageOptions,
	type ListOptions,
	postGroupStatus,
	type ReplyButtonsOptions,
	type StickerOptions,
	type StickerPack,
	sendAlbum,
	sendAndWrap,
	sendEvent,
	sendHdMedia,
	sendImagePoll,
	sendInteractive,
	sendList,
	sendReplyButtons,
	sendSticker,
	sendStickerPack,
	toNativeJid,
} from "../structures/index.js";
import type {
	BaileysVoipSetting,
	BaileysVoipStatus,
	CallManager,
} from "../voip/index.js";

/**
 * Options for {@link BaileysMessagingService.sendRaw}: the client to send
 * from, plus Baileys' full `MiscMessageGenerationOptions`.
 */
export interface RawSendOptions extends MessagingOptions {
	sendOptions?: MiscMessageGenerationOptions;
}

/**
 * Baileys escape hatch.
 *
 * Sending media, presence, read receipts, revokes and the social operations
 * are portable and live on `NestWhatsMessagingService`, which this extends —
 * use those unless you need something Baileys alone offers: HD media, albums,
 * image polls, buttons and lists, group statuses, group history, calls,
 * asking for or sharing a phone number, LID lookups, or anything else
 * through `sendRaw`. It is also where a passkey
 * challenge is answered by client name, which is what an HTTP endpoint has.
 */
@Injectable()
export class BaileysMessagingService extends NestWhatsMessagingService {
	private getRawSocket(clientName?: string): WASocket {
		return this.getAdapter(clientName).raw as WASocket;
	}

	private getBaileysAdapter(clientName?: string): BaileysAdapter {
		const adapter = this.getAdapter(clientName);
		if (typeof (adapter as BaileysAdapter).resolvePasskey !== "function") {
			throw new Error(
				`[NestWhats] Client "${clientName ?? "default"}" is not a Baileys client`,
			);
		}
		return adapter as BaileysAdapter;
	}

	/**
	 * Answers the `passkeyChallenge` a client is waiting on, from wherever the
	 * assertion arrived — an HTTP endpoint the account holder's browser posted
	 * to, a job that reached a vault. Throws when no challenge is waiting.
	 */
	public resolvePasskey(
		assertion: WebAuthnAssertion,
		options?: MessagingOptions,
	): void {
		this.getBaileysAdapter(options?.client).resolvePasskey(assertion);
	}

	/** Gives up on a client's pending passkey challenge, if any. */
	public rejectPasskey(reason?: unknown, options?: MessagingOptions): void {
		this.getBaileysAdapter(options?.client).rejectPasskey(reason);
	}

	/**
	 * Sends any `AnyMessageContent` with the full `MiscMessageGenerationOptions`
	 * surface. Ids are normalised first, so a canonical id taken from a message
	 * works here exactly as it does on the portable methods.
	 */
	public async sendRaw(
		chatId: string,
		content: AnyMessageContent,
		options?: RawSendOptions,
	): Promise<WAMessage> {
		const socket = this.getRawSocket(options?.client);
		const sent = await socket.sendMessage(
			toNativeJid(chatId),
			content,
			options?.sendOptions,
		);
		if (!sent) {
			throw new Error(
				`[NestWhats] Baileys did not return the message sent to ${chatId}`,
			);
		}
		return sent;
	}

	/** Sends `media` with `hd` as its full-resolution copy. See {@link sendHdMedia}. */
	public sendHdMedia(
		chatId: string,
		media: NestWhatsMedia,
		hd: NestWhatsMedia,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendHdMedia(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			media,
			hd,
		);
	}

	/** Groups images and videos as one album; the album message comes first. */
	public sendAlbum(
		chatId: string,
		items: NestWhatsMedia[],
		options?: MessagingOptions,
	): Promise<BaileysMessage[]> {
		return sendAlbum(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			items,
		);
	}

	/** A poll whose options are pictures. Votes arrive as `pollVote`. */
	public sendImagePoll(
		chatId: string,
		poll: ImagePoll,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendImagePoll(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			poll,
		);
	}

	/** An event people answer going, not going or maybe. Answers arrive as `eventResponse`. */
	public sendEvent(
		chatId: string,
		event: BaileysEventInvite,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendEvent(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			event,
		);
	}

	/** Sends a sticker, with a sound when `stickerOptions.sound` is given. */
	public sendSticker(
		chatId: string,
		sticker: NestWhatsMedia,
		stickerOptions?: StickerOptions,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendSticker(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			sticker,
			stickerOptions,
		);
	}

	/** Sends up to 60 stickers as one pack recipients open and save. */
	public sendStickerPack(
		chatId: string,
		pack: StickerPack,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendStickerPack(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			pack,
		);
	}

	/**
	 * Asks the contact to share their phone number — for business accounts
	 * talking to someone known only by a LID.
	 */
	public requestPhoneNumber(
		chatId: string,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendAndWrap(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			{ requestPhoneNumber: true },
		);
	}

	/** Shares this account's phone number with the contact. */
	public sharePhoneNumber(
		chatId: string,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendAndWrap(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			{ sharePhoneNumber: true },
		);
	}

	/**
	 * Sends text, or one image or video, for WhatsApp to post at `at`. See
	 * {@link BaileysAdapter.scheduleMessage}.
	 */
	public scheduleMessage(
		chatId: string,
		content: NestWhatsMessageContent,
		at: Date | number,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return this.getBaileysAdapter(options?.client).scheduleMessage(
			chatId,
			content,
			at,
		);
	}

	/** Cancels a scheduled message before WhatsApp posts it. */
	public unscheduleMessage(
		chatId: string,
		messageId: string,
		options?: MessagingOptions,
	): Promise<void> {
		return this.getBaileysAdapter(options?.client).unscheduleMessage(
			chatId,
			messageId,
		);
	}

	/** The devices of this WhatsApp Business account that can take chats. */
	public getAgents(
		options?: MessagingOptions,
	): Promise<BaileysBusinessAgent[]> {
		return this.getBaileysAdapter(options?.client).getAgents();
	}

	/** Who a chat is assigned to; `undefined` when nobody. */
	public getChatAssignment(
		chatId: string,
		options?: MessagingOptions,
	): Promise<BaileysBusinessAgent | undefined> {
		return this.getBaileysAdapter(options?.client).getChatAssignment(chatId);
	}

	/** The chats assigned to an agent. */
	public getAssignedChats(
		agent: string | BaileysBusinessAgent,
		options?: MessagingOptions,
	): Promise<string[]> {
		return this.getBaileysAdapter(options?.client).getAssignedChats(agent);
	}

	public assignChat(
		chatId: string,
		agent: string | BaileysBusinessAgent,
		options?: MessagingOptions,
	): Promise<void> {
		return this.getBaileysAdapter(options?.client).assignChat(chatId, agent);
	}

	public unassignChat(
		chatId: string,
		options?: MessagingOptions,
	): Promise<void> {
		return this.getBaileysAdapter(options?.client).unassignChat(chatId);
	}

	/** This account's username, its state and its key. */
	public getUsername(options?: MessagingOptions): Promise<BaileysUsernameInfo> {
		return this.getBaileysAdapter(options?.client).getUsername();
	}

	public setUsername(
		username: string,
		options?: MessagingOptions,
	): Promise<void> {
		return this.getBaileysAdapter(options?.client).setUsername(username);
	}

	public removeUsername(options?: MessagingOptions): Promise<void> {
		return this.getBaileysAdapter(options?.client).removeUsername();
	}

	public checkUsernameAvailability(
		username: string,
		options?: MessagingOptions,
	): Promise<BaileysUsernameAvailability> {
		return this.getBaileysAdapter(options?.client).checkUsernameAvailability(
			username,
		);
	}

	public setUsernameKey(
		key: string,
		options?: MessagingOptions,
	): Promise<void> {
		return this.getBaileysAdapter(options?.client).setUsernameKey(key);
	}

	public removeUsernameKey(options?: MessagingOptions): Promise<void> {
		return this.getBaileysAdapter(options?.client).removeUsernameKey();
	}

	/** Who has a username; `undefined` when nobody does. */
	public resolveUsername(
		username: string,
		key?: string,
		options?: MessagingOptions,
	): Promise<BaileysResolvedUsername | undefined> {
		return this.getBaileysAdapter(options?.client).resolveUsername(
			username,
			key,
		);
	}

	/** The usernames of some contacts. */
	public getUsernames(
		contactIds: string[],
		options?: MessagingOptions,
	): Promise<BaileysContactUsername[]> {
		return this.getBaileysAdapter(options?.client).getUsernames(...contactIds);
	}

	/** One page of a business's catalog; this account's when `businessId` is omitted. */
	public getCatalog(
		businessId?: string,
		catalogOptions?: BaileysCatalogOptions,
		options?: MessagingOptions,
	): Promise<BaileysCatalogPage> {
		return this.getBaileysAdapter(options?.client).getCatalog(
			businessId,
			catalogOptions,
		);
	}

	/** Adds a product to this account's catalog. */
	public createProduct(
		product: BaileysProductInput,
		options?: MessagingOptions,
	): Promise<BaileysProduct> {
		return this.getBaileysAdapter(options?.client).createProduct(product);
	}

	/** Replaces a product of this account's catalog. */
	public updateProduct(
		productId: string,
		product: Omit<BaileysProductInput, "originCountryCode">,
		options?: MessagingOptions,
	): Promise<BaileysProduct> {
		return this.getBaileysAdapter(options?.client).updateProduct(
			productId,
			product,
		);
	}

	/** Removes products from this account's catalog; answers how many went. */
	public deleteProducts(
		productIds: string[],
		options?: MessagingOptions,
	): Promise<number> {
		return this.getBaileysAdapter(options?.client).deleteProducts(
			...productIds,
		);
	}

	/** A business's catalog collections; this account's when `businessId` is omitted. */
	public getCollections(
		businessId?: string,
		limit?: number,
		options?: MessagingOptions,
	): Promise<BaileysCatalogCollection[]> {
		return this.getBaileysAdapter(options?.client).getCollections(
			businessId,
			limit,
		);
	}

	/** The communities this account belongs to. */
	public getCommunities(options?: MessagingOptions): Promise<BaileysChat[]> {
		return this.getBaileysAdapter(options?.client).getCommunities();
	}

	/** The phone-number id behind a LID, from stored mappings only. */
	public getPhoneNumber(
		contactId: string,
		options?: MessagingOptions,
	): Promise<string | undefined> {
		return this.getBaileysAdapter(options?.client).getPhoneNumber(contactId);
	}

	/** The LID behind a phone-number id, from stored mappings only. */
	public getLid(
		contactId: string,
		options?: MessagingOptions,
	): Promise<string | undefined> {
		return this.getBaileysAdapter(options?.client).getLid(contactId);
	}

	/**
	 * A status, with up to five contacts or groups mentioned in it through
	 * `statusOptions.mentions`.
	 */
	public override postStatus(
		content: NestWhatsMessageContent,
		statusOptions?: BaileysPostStatusOptions,
		options?: MessagingOptions,
	): Promise<NestWhatsMessage> {
		return super.postStatus(content, statusOptions, options);
	}

	/** Native flow buttons or a carousel. See {@link sendInteractive}. */
	public sendInteractive(
		chatId: string,
		interactive: InteractiveMessageOptions,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendInteractive(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			interactive,
		);
	}

	/** A single-select list. Answers arrive as `interactiveReply`. */
	public sendList(
		chatId: string,
		list: ListOptions,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendList(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			list,
		);
	}

	/** Reply buttons, sent as native flow quick replies. Answers arrive as `interactiveReply`. */
	public sendReplyButtons(
		chatId: string,
		replyButtons: ReplyButtonsOptions,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return sendReplyButtons(
			this.getBaileysAdapter(options?.client),
			toNativeJid(chatId),
			replyButtons,
		);
	}

	/**
	 * A status only the group's members see. React to or delete it through
	 * the returned message; see {@link postGroupStatus}.
	 */
	public postGroupStatus(
		groupId: string,
		content: NestWhatsMessageContent,
		statusOptions?: GroupStatusOptions,
		options?: MessagingOptions,
	): Promise<BaileysMessage> {
		return postGroupStatus(
			this.getBaileysAdapter(options?.client),
			toNativeJid(groupId),
			content,
			statusOptions,
		);
	}

	/** Sends the group's recent messages to new members. See {@link BaileysAdapter.sendGroupHistory}. */
	public sendGroupHistory(
		groupId: string,
		receivers: string[],
		historyOptions?: GroupHistoryOptions,
		options?: MessagingOptions,
	): Promise<SendGroupHistoryResult> {
		return this.getBaileysAdapter(options?.client).sendGroupHistory(
			groupId,
			receivers,
			historyOptions,
		);
	}

	/** Imports a history bundle another member sent; the messages arrive as `messagingHistorySet`. */
	public importGroupHistory(
		message: BaileysMessage,
		options?: MessagingOptions,
	): Promise<WAMessage[]> {
		return this.getBaileysAdapter(options?.client).importGroupHistory(message);
	}

	/** Who may send the group's history to new members. */
	public setGroupHistoryShareMode(
		groupId: string,
		mode: "admin_share" | "all_member_share",
		options?: MessagingOptions,
	): Promise<void> {
		return this.getBaileysAdapter(options?.client).setGroupHistoryShareMode(
			groupId,
			mode,
		);
	}

	/** Whether to offer the recent messages when this account adds someone. */
	public setGroupHistoryToggle(
		groupId: string,
		enabled: boolean,
		options?: MessagingOptions,
	): Promise<void> {
		return this.getBaileysAdapter(options?.client).setGroupHistoryToggle(
			groupId,
			enabled,
		);
	}

	/**
	 * The client's `baileys-voip` call manager, started if it was not. Calls
	 * made on it directly skip the client's limits; `placeCall` keeps them.
	 */
	public getCallManager(options?: MessagingOptions): Promise<CallManager> {
		return this.getBaileysAdapter(options?.client).getCallManager();
	}

	/**
	 * Calls a contact, inside the client's call limits. Resolves once the
	 * offer is out, with the call ringing; wait for it with
	 * `entersState(call, CallStatus.Active, ms)` from `baileys-voip`. Rejects
	 * with `CallRefusedError` when calls are off, full, or video is not allowed.
	 */
	public placeCall(
		contactId: string,
		callOptions?: CallMediaOptions,
		options?: MessagingOptions,
	): Promise<Call> {
		return this.getBaileysAdapter(options?.client).placeCall(
			contactId,
			callOptions,
		);
	}

	/**
	 * Starts a group call: a group id rings every member, a list of contacts
	 * rings them. Inside the client's call limits, like `placeCall`.
	 */
	public placeGroupCall(
		targets: string | string[],
		callOptions?: GroupCallOptions,
		options?: MessagingOptions,
	): Promise<Call> {
		return this.getBaileysAdapter(options?.client).placeGroupCall(
			targets,
			callOptions,
		);
	}

	/**
	 * Turns calls on for a client, or changes their settings, without
	 * restarting it. `true` or a mode keeps the client's configured limits;
	 * an object replaces them. Rejects when `baileys-voip` is not installed.
	 */
	public enableVoip(
		setting?: BaileysVoipSetting,
		options?: MessagingOptions,
	): Promise<void> {
		return this.getBaileysAdapter(options?.client).enableVoip(setting);
	}

	/** Turns calls off for a client: hangs up and unloads the call engine. */
	public disableVoip(options?: MessagingOptions): Promise<void> {
		return this.getBaileysAdapter(options?.client).disableVoip();
	}

	/** Where calls stand on a client: mode, engine loaded, calls in progress. */
	public getVoipStatus(options?: MessagingOptions): BaileysVoipStatus {
		return this.getBaileysAdapter(options?.client).voipStatus;
	}
}
