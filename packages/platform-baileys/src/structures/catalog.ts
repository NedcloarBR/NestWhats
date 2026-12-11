import type { CatalogCollection, Product } from "baileys";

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
