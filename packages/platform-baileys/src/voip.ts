import type { Logger } from "@nestjs/common";
import type { WASocket } from "baileys";
import type {
	CallManager,
	CallManagerOptions,
	GroupCallNotice,
	IncomingCall,
	MissedCallInfo,
	MissedCallReason,
} from "baileys-voip";
import { toCanonicalJid } from "./structures/jid.js";

export type { CallManager, GroupCallNotice, IncomingCall } from "baileys-voip";

/** What `baileys-voip`'s call manager takes, such as `dialRelay` in a browser. */
export type BaileysVoipOptions = CallManagerOptions;

/** A call that stopped ringing before it was answered here. */
export interface BaileysMissedCall {
	callId: string;
	/** `offline` (offered while this device was offline), `remote`, or the caller's reason. */
	reason: MissedCallReason;
	/** Canonical id of the caller's device. */
	from: string;
	/** Milliseconds since the epoch, when WhatsApp sent one. */
	timestamp?: number;
}

/** A call another of this account's devices answered or declined. */
export interface BaileysCallEndedElsewhere {
	callId: string;
	outcome: "accepted" | "rejected" | (string & {});
	from: string;
	timestamp?: number;
}

type VoipModule = Pick<typeof import("baileys-voip"), "createCallManager">;

/** What the bridge reports back to the adapter. */
export interface VoipBridgeEvents {
	incomingCall(call: IncomingCall): void;
	missedCall(call: BaileysMissedCall): void;
	callEndedElsewhere(call: BaileysCallEndedElsewhere): void;
	groupCallNotice(notice: GroupCallNotice): void;
	voipError(error: unknown): void;
}

const MISSING_PACKAGE =
	"Calls need `baileys-voip` and `node-datachannel` installed next to this package: `npm i baileys-voip node-datachannel`";

const toMillis = (seconds?: number) =>
	seconds === undefined ? undefined : seconds * 1000;

/**
 * Keeps one `baileys-voip` call manager on the adapter's current socket.
 *
 * A manager belongs to one socket and the adapter builds a new socket on
 * every reconnect, so the manager is rebuilt with it and its events are
 * re-emitted through the adapter: listeners attached once keep working
 * across reconnects.
 */
export class VoipBridge {
	private manager?: Promise<CallManager>;

	public constructor(
		private readonly options: BaileysVoipOptions,
		private readonly events: VoipBridgeEvents,
		private readonly logger: Logger,
		private readonly label: string,
		private readonly load: () => Promise<VoipModule> = () =>
			import("baileys-voip"),
	) {}

	/** Starts a manager on `sock`. Call {@link detach} for the previous socket first. */
	public attach(sock: WASocket): void {
		const manager = this.load().then(
			({ createCallManager }) => {
				// baileys-voip types its socket from `baileys`, the unscoped name of
				// the same package; the two declarations are the same shape.
				const created = createCallManager(
					sock as unknown as Parameters<typeof createCallManager>[0],
					this.options,
				);
				this.wire(created);
				return created;
			},
			(err: unknown) => {
				throw new Error(`[NestWhats] ${MISSING_PACKAGE}`, { cause: err });
			},
		);
		manager.catch((err: unknown) =>
			this.logger.error(
				`${this.label}Calls are unavailable: ${err instanceof Error ? err.message : String(err)}`,
			),
		);
		this.manager = manager;
	}

	/** The manager of the current socket; rejects when there is none or it failed to start. */
	public current(): Promise<CallManager> {
		if (!this.manager) {
			return Promise.reject(
				new Error(
					"[NestWhats] No call manager yet: the client has no socket. Call initialize() first",
				),
			);
		}
		return this.manager;
	}

	/** Hangs up the calls of the current socket and stops listening to it. */
	public async detach(): Promise<void> {
		const manager = this.manager;
		this.manager = undefined;
		const started = await manager?.catch(() => undefined);
		await started?.destroy();
	}

	private wire(manager: CallManager): void {
		manager.on("incoming", (call: IncomingCall) =>
			this.events.incomingCall(call),
		);
		manager.on(
			"missed",
			(callId: string, reason: MissedCallReason, info: MissedCallInfo) =>
				this.events.missedCall({
					callId,
					reason,
					from: toCanonicalJid(info.from),
					timestamp: toMillis(info.timestamp),
				}),
		);
		manager.on(
			"endedElsewhere",
			(callId: string, outcome: string, info: MissedCallInfo) =>
				this.events.callEndedElsewhere({
					callId,
					outcome,
					from: toCanonicalJid(info.from),
					timestamp: toMillis(info.timestamp),
				}),
		);
		manager.on("groupCallNotice", (notice: GroupCallNotice) =>
			this.events.groupCallNotice(notice),
		);
		// Listening to `error` also keeps an unhandled one from ending the process.
		manager.on("error", (error: unknown) => this.events.voipError(error));
	}
}
