import type {
	Call,
	CallMediaOptions,
	GroupCallParticipant,
	IncomingCall,
} from "baileys-voip";
import { toCanonicalJid } from "../structures/jid.js";

/**
 * A call ringing on this device, with canonical ids. `accept()` goes through
 * the client's call settings — its limits and its `video` option — and
 * rejects with `CallRefusedError` when they do not allow it. `raw` is the
 * `baileys-voip` object.
 */
export class BaileysIncomingCall {
	public constructor(
		public readonly raw: IncomingCall,
		private readonly answer: (options?: CallMediaOptions) => Promise<Call>,
	) {}

	public get id(): string {
		return this.raw.id;
	}

	/** The caller's device. */
	public get from(): string {
		return toCanonicalJid(this.raw.from);
	}

	/** The caller, by LID or phone number; for a group call, who started it. */
	public get caller(): string {
		return toCanonicalJid(this.raw.caller);
	}

	/** The caller's phone number, when WhatsApp shared it. */
	public get callerPhone(): string | undefined {
		const pn = this.raw.callerPn;
		return pn ? toCanonicalJid(pn) : undefined;
	}

	/** The caller's push name, when present. */
	public get name(): string | undefined {
		return this.raw.name;
	}

	public get isVideo(): boolean {
		return this.raw.isVideo;
	}

	public get isGroup(): boolean {
		return this.raw.isGroup;
	}

	public get groupId(): string | undefined {
		const group = this.raw.groupJid;
		return group ? toCanonicalJid(group) : undefined;
	}

	/** Who is in the group call already, as the offer listed them. */
	public get participants(): GroupCallParticipant[] {
		return this.raw.participants;
	}

	/** Answers; with `video`, a video call is answered with video. */
	public accept(options?: CallMediaOptions): Promise<Call> {
		return this.answer(options);
	}

	/** Declines the call on every device of this account. */
	public reject(): Promise<void> {
		return this.raw.reject();
	}
}
