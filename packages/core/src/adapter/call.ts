/** Where a call is in its life, as the platforms report it. */
export enum NestWhatsCallStatus {
	/** Someone is calling this account. */
	Offer = "offer",
	Ringing = "ringing",
	Accepted = "accepted",
	Rejected = "rejected",
	/** Nobody answered: a missed call. */
	Timeout = "timeout",
	/** The call ended. */
	Ended = "ended",
}

/** A call, incoming or in progress. */
export interface NestWhatsCall {
	/** Platform id of the call; the same across its updates. */
	id: string;
	status: NestWhatsCallStatus;
	/** Canonical id of whoever started it. */
	from: string;
	/** Canonical id of the group, for a group call. */
	groupId?: string;
	isGroup: boolean;
	isVideo: boolean;
	/**
	 * The caller's phone number, when WhatsApp addressed them by a private id
	 * (LID) and the number is known anyway.
	 */
	callerPhone?: string;
	/** Epoch milliseconds. */
	timestamp: number;
}
