import type { CatalogCollection, Product } from "baileys";
import type { NestWhatsMedia } from "nestwhats";

export type BaileysProduct = Product;
export type BaileysCatalogCollection = CatalogCollection;

/** One page of a business catalog. */
export interface BaileysCatalogPage {
	products: BaileysProduct[];
	/** Pass back as `cursor` for the next page; absent on the last one. */
	nextCursor?: string;
}

export interface BaileysCatalogOptions {
	/** Products per page. */
	limit?: number;
	/** Where the previous page ended. */
	cursor?: string;
}

/** A product to add to this account's catalog. */
export interface BaileysProductInput {
	name: string;
	description: string;
	/** In the currency's major unit, e.g. 19.9. */
	price: number;
	/** ISO 4217, e.g. `BRL`. */
	currency: string;
	images: NestWhatsMedia[];
	/** The business's own code for it. */
	retailerId?: string;
	url?: string;
	isHidden?: boolean;
	/** ISO 3166 code of where it is made. */
	originCountryCode?: string;
}
