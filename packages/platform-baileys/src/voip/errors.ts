import { NestWhatsError } from "nestwhats";

/**
 * - `off`: calls are not enabled on this client.
 * - `limit`: the client's `maxConcurrentCalls`, or the shared budget, is full.
 * - `video`: video was asked for and the client's `video` option is off.
 */
export type CallRefusalReason = "off" | "limit" | "video";

/** A call this client's call settings do not allow. */
export class CallRefusedError extends NestWhatsError {
	public constructor(
		public readonly reason: CallRefusalReason,
		message: string,
	) {
		super(`[NestWhats] ${message}`);
	}
}
