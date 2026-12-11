import type { Logger } from "@nestjs/common";
import type { WASocket } from "baileys";
import type {
	Call,
	CallManager,
	CallMediaOptions,
	CallState,
	GroupCallNotice,
	IncomingCall,
	MissedCallInfo,
	MissedCallReason,
} from "baileys-voip";
import { toCanonicalJid } from "../structures/jid.js";
import {
	type ModuleResolver,
	missingVoipMessage,
	missingVoipPackages,
	resolveModule,
	warnOnce,
} from "./dependencies.js";
import { CallRefusedError } from "./errors.js";
import { BaileysIncomingCall } from "./incoming-call.js";
import {
	type BaileysVoipMode,
	type BaileysVoipSetting,
	type ResolvedVoipOptions,
	resolveVoipOptions,
	withConfiguredLimits,
} from "./options.js";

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

/** Where calls stand on one client. */
export interface BaileysVoipStatus {
	mode: BaileysVoipMode;
	/** Whether the call engine is loaded right now. */
	running: boolean;
	/** Calls placed or answered and not over yet. */
	activeCalls: number;
	maxConcurrentCalls?: number;
	video: boolean;
}

/** What the controller reports back to the adapter. */
export interface VoipEvents {
	incomingCall(call: BaileysIncomingCall): void;
	/** An offer the limits leave no room for. It keeps ringing elsewhere unless rejected. */
	callRefused(call: BaileysIncomingCall): void;
	missedCall(call: BaileysMissedCall): void;
	callEndedElsewhere(call: BaileysCallEndedElsewhere): void;
	groupCallNotice(notice: GroupCallNotice): void;
	voipError(error: unknown): void;
}

type VoipModule = Pick<typeof import("baileys-voip"), "createCallManager">;

export interface VoipDependencies {
	load?: () => Promise<VoipModule>;
	resolve?: ModuleResolver;
}

const ENDED = "ended";

const toMillis = (seconds?: number) =>
	seconds === undefined ? undefined : seconds * 1000;

const describe = (err: unknown) =>
	err instanceof Error ? err.message : String(err);

/**
 * Turns calls on and off for one client, and keeps them inside its limits.
 *
 * A `baileys-voip` call manager belongs to one socket, and the adapter builds
 * a new socket on every reconnect, so the manager follows the socket and its
 * events are re-emitted through the adapter. The engine behind it loads only
 * while calls are on: in `full` mode for as long as the client is connected,
 * in `outgoing` mode only around calls.
 */
export class VoipController {
	private options?: ResolvedVoipOptions;
	private sock?: WASocket;
	private manager?: Promise<CallManager>;
	private idleTimer?: NodeJS.Timeout;
	/** Places held, counted from the moment a call is dialled or accepted. */
	private reserved = 0;
	/** Calls in progress and how to let go of each one's place. */
	private readonly calls = new Map<Call, () => void>();
	private readonly load: () => Promise<VoipModule>;
	private readonly resolve: ModuleResolver;

	public constructor(
		private readonly configured: BaileysVoipSetting | undefined,
		private readonly events: VoipEvents,
		private readonly logger: Logger,
		private readonly label: string,
		dependencies: VoipDependencies = {},
	) {
		this.load = dependencies.load ?? (() => import("baileys-voip"));
		this.resolve = dependencies.resolve ?? resolveModule;
		const options = resolveVoipOptions(configured);
		if (!options) return;
		const missing = this.missingFor(options);
		if (missing.length > 0) {
			warnOnce(
				"BaileysAdapter",
				`Calls are off: ${missingVoipMessage(missing)}`,
			);
			return;
		}
		this.options = options;
	}

	public get status(): BaileysVoipStatus {
		const options = this.options;
		return {
			mode: options?.mode ?? "off",
			running: !!this.manager,
			activeCalls: this.reserved,
			maxConcurrentCalls: options?.maxConcurrentCalls,
			video: options?.video ?? false,
		};
	}

	/** Whether offers go to the call engine rather than to Baileys alone. */
	public get answersOffers(): boolean {
		return this.options?.mode === "full";
	}

	/**
	 * Turns calls on, or changes how they work. `true` or a mode keeps the
	 * limits this client was configured with; an object replaces them. Calls
	 * in progress are hung up when the settings change.
	 */
	public async enable(setting: BaileysVoipSetting = true): Promise<void> {
		const options = resolveVoipOptions(
			withConfiguredLimits(this.configured, setting),
		);
		if (!options) return this.disable();
		const missing = this.missingFor(options);
		if (missing.length > 0) {
			throw new Error(`[NestWhats] ${missingVoipMessage(missing)}`);
		}
		await this.stop();
		this.options = options;
		if (this.sock && options.mode === "full") this.startQuietly();
	}

	/** Turns calls off: hangs up and unloads the engine. */
	public async disable(): Promise<void> {
		this.options = undefined;
		await this.stop();
	}

	/** Follows a new socket. Call {@link detach} for the previous one first. */
	public attach(sock: WASocket): void {
		this.sock = sock;
		if (this.options?.mode === "full") this.startQuietly();
	}

	/** Hangs up the calls of the current socket and stops listening to it. */
	public async detach(): Promise<void> {
		this.sock = undefined;
		await this.stop();
	}

	/**
	 * The call manager of the current socket, started if it was not. Calls
	 * made through it directly skip this client's limits.
	 */
	public current(): Promise<CallManager> {
		try {
			this.require();
		} catch (err: unknown) {
			return Promise.reject(err);
		}
		return this.start();
	}

	/** Dials through the manager inside this client's limits. */
	public async place(
		dial: (manager: CallManager) => Promise<Call>,
		media?: CallMediaOptions,
	): Promise<Call> {
		const release = this.reserve(media);
		try {
			const call = await dial(await this.start());
			this.track(call, release);
			return call;
		} catch (err: unknown) {
			release();
			this.scheduleIdleStop();
			throw err;
		}
	}

	private require(): ResolvedVoipOptions {
		if (!this.options) {
			throw new CallRefusedError(
				"off",
				"Calls are off on this client: set the `voip` option or call enableVoip()",
			);
		}
		if (!this.sock) {
			throw new Error(
				"[NestWhats] No call manager yet: the client has no socket. Call initialize() first",
			);
		}
		return this.options;
	}

	private missingFor(options: ResolvedVoipOptions): string[] {
		return missingVoipPackages(!options.manager.dialRelay, this.resolve);
	}

	private hasRoom(options: ResolvedVoipOptions): boolean {
		return (
			this.reserved < options.maxConcurrentCalls &&
			(options.budget?.hasRoom ?? true)
		);
	}

	/** Holds a place for one call, or refuses; the answer lets go of it once. */
	private reserve(media?: CallMediaOptions): () => void {
		const options = this.require();
		if (media?.video && !options.video) {
			throw new CallRefusedError(
				"video",
				"Video is off on this client: set `voip.video` to place or answer with video",
			);
		}
		if (
			this.reserved >= options.maxConcurrentCalls ||
			(options.budget && !options.budget.tryAcquire())
		) {
			throw new CallRefusedError(
				"limit",
				`No room for another call: ${this.reserved} of ${options.maxConcurrentCalls} on this client${options.budget ? `, ${options.budget.inUse} of ${options.budget.max} shared` : ""}`,
			);
		}
		this.reserved++;
		const budget = options.budget;
		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.reserved--;
			budget?.release();
		};
	}

	private track(call: Call, release: () => void): void {
		const max = this.options?.maxCallDurationMs;
		const timer =
			max === undefined
				? undefined
				: setTimeout(() => {
						this.logger.log(
							`${this.label}Hanging up call ${call.id}: it reached ${max} ms`,
						);
						void call.hangup();
					}, max);
		timer?.unref();
		const end = () => {
			clearTimeout(timer);
			this.calls.delete(call);
			release();
			this.scheduleIdleStop();
		};
		if ((call.status as string) === ENDED) {
			end();
			return;
		}
		this.calls.set(call, end);
		call.on("stateChange", (_previous: CallState, state: CallState) => {
			if ((state.status as string) === ENDED) end();
		});
	}

	private start(): Promise<CallManager> {
		if (this.manager) return this.manager;
		const sock = this.sock;
		if (!sock) return Promise.reject(new Error("[NestWhats] No socket"));
		const managerOptions = this.options?.manager;
		const manager = this.load().then(
			({ createCallManager }) => {
				const created = createCallManager(sock, managerOptions);
				this.wire(created);
				this.logger.debug(`${this.label}Call engine started`);
				return created;
			},
			(err: unknown) => {
				throw new Error(`[NestWhats] ${missingVoipMessage(["baileys-voip"])}`, {
					cause: err,
				});
			},
		);
		this.manager = manager;
		this.scheduleIdleStop();
		return manager;
	}

	private startQuietly(): void {
		this.start().catch((err: unknown) =>
			this.logger.error(`${this.label}Calls are unavailable: ${describe(err)}`),
		);
	}

	private async stop(): Promise<void> {
		clearTimeout(this.idleTimer);
		this.idleTimer = undefined;
		const manager = this.manager;
		this.manager = undefined;
		const started = await manager?.catch(() => undefined);
		await started?.destroy();
		for (const end of [...this.calls.values()]) end();
	}

	/** In `outgoing` mode, unloads the engine once calls have been over for a while. */
	private scheduleIdleStop(): void {
		const options = this.options;
		if (options?.mode !== "outgoing" || !this.manager) return;
		clearTimeout(this.idleTimer);
		if (this.reserved > 0) return;
		this.idleTimer = setTimeout(
			() => void this.stopIfIdle(),
			options.idleShutdownMs,
		);
		this.idleTimer.unref();
	}

	private async stopIfIdle(): Promise<void> {
		const manager = await this.manager?.catch(() => undefined);
		if (this.reserved > 0) return;
		// Calls placed on the manager directly are not counted; wait for them.
		if (manager && (manager.active.size > 0 || manager.ringing.size > 0)) {
			this.scheduleIdleStop();
			return;
		}
		await this.stop();
	}

	private onIncoming(raw: IncomingCall): void {
		const options = this.options;
		if (options?.mode !== "full") return;
		const call = new BaileysIncomingCall(raw, (media) =>
			this.answer(raw, media),
		);
		if (this.hasRoom(options)) this.events.incomingCall(call);
		else this.events.callRefused(call);
	}

	private async answer(
		raw: IncomingCall,
		media?: CallMediaOptions,
	): Promise<Call> {
		const release = this.reserve(media);
		try {
			const call = await raw.accept(media);
			this.track(call, release);
			return call;
		} catch (err: unknown) {
			release();
			throw err;
		}
	}

	private wire(manager: CallManager): void {
		manager.on("incoming", (call: IncomingCall) => this.onIncoming(call));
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
