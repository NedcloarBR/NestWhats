import type { Readable } from "node:stream";

/**
 * Portable media payload.
 *
 * Platforms disagree on the wire shape — whatsapp-web.js wants base64 in a
 * `MessageMedia`, Baileys wants a Buffer or a stream — so the contract uses the
 * Node primitive and each adapter converts at its own boundary.
 */
export interface NestWhatsMedia {
	data: Buffer;
	/** IANA type, e.g. `image/jpeg`. */
	mimetype: string;
	filename?: string;
	/** Text shown alongside the media, where the platform supports it. */
	caption?: string;
}

/**
 * An attachment as it arrives, for files too big to hold in memory.
 *
 * Read `stream` to the end before trusting what came out of it: platforms that
 * check the file's integrity can only do so once the last byte is in, and
 * signal a mismatch as an `error` on the stream rather than up front.
 */
export interface NestWhatsMediaStream {
	stream: Readable;
	/** IANA type, e.g. `video/mp4`. */
	mimetype: string;
	filename?: string;
	/** Size in bytes, when the platform knows it before the download. */
	size?: number;
}

/** What `sendMessage` and `reply` accept: plain text, or media. */
export type NestWhatsMessageContent = string | NestWhatsMedia;
