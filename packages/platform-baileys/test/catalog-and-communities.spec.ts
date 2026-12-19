import type { WASocket } from "baileys";
import { NestWhatsMessageType } from "nestwhats";
import { describe, expect, it, vi } from "vitest";
import { BaileysAdapter } from "../src/adapter.js";
import { MESSAGE_TYPE_MAP } from "../src/structures/message-type.map.js";

function adapterWith(socket: Partial<WASocket>): BaileysAdapter {
	const adapter = new BaileysAdapter({}, "shop");
	vi.spyOn(adapter, "socket", "get").mockReturnValue(socket as WASocket);
	return adapter;
}

const group = (id: string) => ({
	id,
	subject: id,
	participants: [],
	isCommunity: true,
});

describe("catalogs", () => {
	it("reads another business's catalog by its canonical id", async () => {
		const getCatalog = vi.fn().mockResolvedValue({
			products: [{ id: "p1", name: "Mug" }],
			nextPageCursor: "next",
		});
		const page = await adapterWith({ getCatalog }).getCatalog(
			"5511999999999@user",
			{ limit: 10, cursor: "c" },
		);
		expect(getCatalog).toHaveBeenCalledWith({
			jid: "5511999999999@s.whatsapp.net",
			limit: 10,
			cursor: "c",
		});
		expect(page).toEqual({
			products: [{ id: "p1", name: "Mug" }],
			nextCursor: "next",
		});
	});

	it("reads this account's own catalog and collections without an id", async () => {
		const getCatalog = vi
			.fn()
			.mockResolvedValue({ products: [], nextPageCursor: undefined });
		const getCollections = vi.fn().mockResolvedValue({ collections: [] });
		const adapter = adapterWith({ getCatalog, getCollections });
		expect(await adapter.getCatalog()).toEqual({
			products: [],
			nextCursor: undefined,
		});
		expect(await adapter.getCollections(undefined, 5)).toEqual([]);
		expect(getCatalog).toHaveBeenCalledWith({
			jid: undefined,
			limit: undefined,
			cursor: undefined,
		});
		expect(getCollections).toHaveBeenCalledWith(undefined, 5);
	});
});

describe("products", () => {
	it("creates, updates and deletes products of this account's catalog", async () => {
		const image = { data: Buffer.from("jpg"), mimetype: "image/jpeg" };
		const productCreate = vi.fn().mockResolvedValue({ id: "p1" });
		const productUpdate = vi.fn().mockResolvedValue({ id: "p1" });
		const productDelete = vi.fn().mockResolvedValue({ deleted: 2 });
		const adapter = adapterWith({
			productCreate,
			productUpdate,
			productDelete,
		});
		const product = {
			name: "Mug",
			description: "Blue",
			price: 19.9,
			currency: "BRL",
			images: [image],
		};
		await adapter.createProduct({ ...product, originCountryCode: "BR" });
		await adapter.updateProduct("p1", product);
		expect(await adapter.deleteProducts("p1", "p2")).toBe(2);
		expect(productCreate).toHaveBeenCalledWith({
			name: "Mug",
			description: "Blue",
			price: 19.9,
			currency: "BRL",
			originCountryCode: "BR",
			images: [image.data],
		});
		expect(productUpdate).toHaveBeenCalledWith("p1", {
			name: "Mug",
			description: "Blue",
			price: 19.9,
			currency: "BRL",
			images: [image.data],
		});
		expect(productDelete).toHaveBeenCalledWith(["p1", "p2"]);
	});
});

describe("communities", () => {
	it("lists the communities this account is in", async () => {
		const communityFetchAllParticipating = vi.fn().mockResolvedValue({
			"1@g.us": group("1@g.us"),
			"2@g.us": group("2@g.us"),
		});
		const communities = await adapterWith({
			communityFetchAllParticipating,
		} as Partial<WASocket>).getCommunities();
		expect(communities).toHaveLength(2);
	});
});

describe("polls", () => {
	it("reads every poll version as a poll", () => {
		for (const key of [
			"pollCreationMessage",
			"pollCreationMessageV2",
			"pollCreationMessageV3",
			"pollCreationMessageV5",
			"pollCreationMessageV6",
		] as const) {
			expect(MESSAGE_TYPE_MAP[key]).toBe(NestWhatsMessageType.Poll);
		}
	});
});
