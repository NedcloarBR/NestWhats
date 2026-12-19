import {
	type UsernameAvailability,
	UsernameErrorCode,
	type UsernameInfo,
	type UsernameValidationError,
	validateUsername as validate,
} from "baileys";

export type BaileysUsernameInfo = UsernameInfo;
export type BaileysUsernameAvailability = UsernameAvailability;
/** The rule a username breaks, as WhatsApp Web checks it before sending. */
export type BaileysUsernameRule = UsernameValidationError;

/**
 * Status codes WhatsApp answers a refused username request with, found on the
 * thrown error as `output.statusCode`.
 */
export const BaileysUsernameErrorCode = UsernameErrorCode;

/**
 * The first rule a username breaks, or `undefined` when WhatsApp would take
 * it. Checks shape only: whether it is free is `checkUsernameAvailability`.
 */
export function validateUsername(
	username: string,
): BaileysUsernameRule | undefined {
	return validate(username);
}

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
