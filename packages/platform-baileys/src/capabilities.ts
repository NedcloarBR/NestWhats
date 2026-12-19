import { registerCapability } from "nestwhats";

/**
 * What Baileys can do that the core has no name for: communities, channels,
 * business catalogs, declining calls, group message history, and the account's privacy
 * settings. They are declared
 * here rather than hidden behind `raw`, so `client.supports('rejectCall')`
 * answers, and a dashboard lists them.
 *
 * The augmentation is the type side; `registerCapability` below is the runtime
 * side. Both run on import, so importing the package is all a consumer does.
 */
declare module "nestwhats" {
	interface AdapterCapabilities {
		/** `createCommunity` — starting a community, a group that holds groups. */
		createCommunity: "createCommunity";
		/** `createNewsletter` — starting a channel (WhatsApp's broadcast feed). */
		createNewsletter: "createNewsletter";
		/** `getNewsletter` — reading a channel, by id or by invite code. */
		readNewsletter: "getNewsletter";
		/** `getCommunity` — reading a community, with the community operations on it. */
		readCommunity: "getCommunity";
		/** `getCommunities` — the communities this account belongs to. */
		listCommunities: "getCommunities";
		/** `getUsername` — this account's username and key, and looking other people up by theirs. */
		usernames: "getUsername";
		/** `assignChat` — handing WhatsApp Business chats to the account's agents. */
		assignChats: "assignChat";
		/** `createProduct` — adding, editing and removing products of this account's catalog. */
		manageCatalog: "createProduct";
		/** `scheduleMessage` — a message WhatsApp posts later, which can be cancelled until then. */
		scheduleMessage: "scheduleMessage";
		/** `getCatalog` — a business's products, this account's or another's. */
		readCatalog: "getCatalog";
		/** `joinGroup` — joining a group by invite code. */
		joinGroup: "joinGroup";
		/** `getInviteInfo` — looking at a group before joining it. */
		previewInvite: "getInviteInfo";
		/** `setDefaultDisappearing` — the account's default timer for new chats. */
		setDisappearing: "setDefaultDisappearing";
		/** `rejectCall` — declining an incoming call. */
		rejectCall: "rejectCall";
		/** `sendGroupHistory` — sending a group's recent messages to new members. */
		groupHistory: "sendGroupHistory";
		/** `getPrivacySettings` — reading the account's privacy settings. */
		readPrivacy: "getPrivacySettings";
		/** `setPrivacySettings` — changing the account's privacy settings. */
		setPrivacy: "setPrivacySettings";
	}
}

registerCapability("createCommunity", "createCommunity");
registerCapability("createNewsletter", "createNewsletter");
registerCapability("readNewsletter", "getNewsletter");
registerCapability("readCommunity", "getCommunity");
registerCapability("listCommunities", "getCommunities");
registerCapability("readCatalog", "getCatalog");
registerCapability("scheduleMessage", "scheduleMessage");
registerCapability("usernames", "getUsername");
registerCapability("assignChats", "assignChat");
registerCapability("manageCatalog", "createProduct");
registerCapability("joinGroup", "joinGroup");
registerCapability("previewInvite", "getInviteInfo");
registerCapability("setDisappearing", "setDefaultDisappearing");
registerCapability("rejectCall", "rejectCall");
registerCapability("groupHistory", "sendGroupHistory");
registerCapability("readPrivacy", "getPrivacySettings");
registerCapability("setPrivacy", "setPrivacySettings");
