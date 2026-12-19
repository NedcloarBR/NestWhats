import type { UsernameAvailability, UsernameInfo } from "baileys";

export type BaileysUsernameInfo = UsernameInfo;
export type BaileysUsernameAvailability = UsernameAvailability;

/**
 * Who has a username: their canonical LID id, or `keyRequired` when the
 * account has a username key and none, or a wrong one, was given.
 */
export type BaileysResolvedUsername =
	| { id: string; username: string }
	| { keyRequired: true };

/** A contact's username; `null` when they have none. */
export interface BaileysContactUsername {
	id: string;
	username: string | null;
}
