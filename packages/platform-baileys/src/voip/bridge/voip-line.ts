import { EventEmitter } from "node:events";
import { Logger } from "@nestjs/common";
import type { Call, CallEndReason, CallMediaOptions } from "baileys-voip";
import type { BaileysAdapter } from "../../adapter.js";
import type {
	BaileysCallEndedElsewhere,
	BaileysMissedCall,
} from "../controller.js";
import { CallRefusedError } from "../errors.js";
import type { BaileysIncomingCall } from "../incoming-call.js";
import {
	BridgeCallSession,
	type MediaFactory,
	type VoipLineStats,
} from "./call-session.js";
import {
	BRIDGE_AUDIO,
	BRIDGE_PROTOCOL_VERSION,
	BRIDGE_VIDEO,
	type BridgeCallInfo,
	type BridgeCommand,
	type BridgeEvent,
	BridgeMediaKind,
	decodeBridgeFrame,
	parseBridgeCommand,
} from "./protocol.js";
import type { BridgeTransport } from "./transport.js";

export interface VoipLineOptions {
	/**
	 * Decides, per command, whether this program may run it: an operator who
	 * only answers, a supervisor who may not dial out. Refused commands come
	 * back to the program as an `error`.
	 */
	canRun?: (command: BridgeCommand) => boolean | Promise<boolean>;
	/** Media waiting to reach the program past which new frames are dropped. Defaults to 1 MiB. */
	maxBufferedBytes?: number;
}

export interface VoipLineEndedCall extends BridgeCallInfo {
	reason?: CallEndReason;
	stats: VoipLineStats;
}

export interface VoipLineEvents {
	callStarted: [call: BridgeCallInfo];
	callEnded: [call: VoipLineEndedCall];
	close: [];
}

/**
 * One program attached to one client's calls, over a transport of the
 * application's choosing. The program hears about every incoming call of the
 * client and the first line to accept takes it; a call belongs to the line
 * that placed or took it, and is hung up when the line closes.
 */
export class VoipLine extends EventEmitter<VoipLineEvents> {
	private readonly sessions = new Map<string, BridgeCallSession>();
	private readonly offers = new Map<string, BaileysIncomingCall>();
	private nextStream = 1;
	private readonly unbind: Array<() => void> = [];
	private closed = false;

	private readonly logger = new Logger("VoipLine");

	/** @internal Lines are opened by {@link VoipBridgeService}. */
	public constructor(
		private readonly transport: BridgeTransport,
		public readonly client: string,
		private readonly adapter: BaileysAdapter,
		private readonly media: MediaFactory,
		private readonly options: VoipLineOptions = {},
	) {
		super();
		this.listen("incomingCall", (offer: BaileysIncomingCall) =>
			this.onOffer(offer),
		);
		this.listen("callRefused", (offer: BaileysIncomingCall) =>
			this.send({ type: "refused", callId: offer.id, from: offer.caller }),
		);
		this.listen("missedCall", (missed: BaileysMissedCall) => {
			this.offers.delete(missed.callId);
			this.send({
				type: "missed",
				callId: missed.callId,
				from: missed.from,
				reason: missed.reason,
			});
		});
		this.listen("callEndedElsewhere", (ended: BaileysCallEndedElsewhere) => {
			this.offers.delete(ended.callId);
			this.send({
				type: "elsewhere",
				callId: ended.callId,
				from: ended.from,
				outcome: ended.outcome,
			});
		});
		this.send({
			type: "hello",
			protocol: BRIDGE_PROTOCOL_VERSION,
			client,
			audio: BRIDGE_AUDIO,
			video: BRIDGE_VIDEO,
			calls: [],
		});
	}

	/** The calls this line holds now. */
	public get calls(): BridgeCallInfo[] {
		return [...this.sessions.values()].map((session) => session.info);
	}

	/** Hands the line a frame the program sent: text is a command, binary is media. */
	public receive(data: string | Uint8Array): void {
		if (this.closed) return;
		if (typeof data === "string") void this.onCommand(data);
		else this.onMedia(data);
	}

	/** Hangs up the line's calls and stops listening to its client. Closing the transport is the caller's. */
	public async close(): Promise<void> {
		if (this.closed) return;
		this.closed = true;
		for (const off of this.unbind) off();
		for (const session of this.sessions.values()) {
			clearInterval(session.report);
			session.close();
			await session.hangup().catch(() => undefined);
		}
		this.sessions.clear();
		this.offers.clear();
		this.emit("close");
	}

	private listen<T>(event: string, handler: (payload: T) => void): void {
		const listener = (payload: T) => handler(payload);
		this.adapter.on(event, listener as (...args: unknown[]) => void);
		this.unbind.push(() =>
			this.adapter.off(event, listener as (...args: unknown[]) => void),
		);
	}

	private onOffer(offer: BaileysIncomingCall): void {
		this.offers.set(offer.id, offer);
		this.logger.debug(
			`[${this.client}] Ringing the program: call ${offer.id} from ${offer.caller}`,
		);
		this.send({
			type: "incoming",
			callId: offer.id,
			from: offer.caller,
			phone: offer.callerPhone,
			name: offer.name,
			video: offer.isVideo,
			group: offer.groupId,
		});
	}

	private async onCommand(text: string): Promise<void> {
		const command = parseBridgeCommand(text);
		if (!command) {
			this.send({ type: "error", message: "Unknown or malformed command" });
			return;
		}
		try {
			if (this.options.canRun && !(await this.options.canRun(command))) {
				throw new Error(`Not allowed: ${command.type}`);
			}
			await this.run(command);
		} catch (err: unknown) {
			this.logger.warn(
				`[${this.client}] ${command.type} failed: ${err instanceof Error ? err.message : String(err)}`,
			);
			this.send({
				type: "error",
				ref: command.ref,
				message: err instanceof Error ? err.message : String(err),
				reason: err instanceof CallRefusedError ? err.reason : undefined,
			});
		}
	}

	private async run(command: BridgeCommand): Promise<void> {
		switch (command.type) {
			case "call": {
				const media: CallMediaOptions = { video: command.video ?? false };
				const to = await this.resolvePeer(command.to);
				const call = await this.adapter.placeCall(to, media);
				this.adopt(call, "outgoing", to, command.ref);
				return;
			}
			case "accept": {
				const offer = this.offers.get(command.callId);
				if (!offer) throw new Error(`No call ${command.callId} is ringing`);
				this.offers.delete(command.callId);
				const call = await offer.accept({ video: command.video ?? false });
				this.adopt(call, "incoming", offer.caller, command.ref);
				return;
			}
			case "reject": {
				const offer = this.offers.get(command.callId);
				if (!offer) throw new Error(`No call ${command.callId} is ringing`);
				this.offers.delete(command.callId);
				await offer.reject();
				break;
			}
			case "hangup":
				await this.session(command.callId).hangup();
				break;
			case "mute":
				this.session(command.callId).mute(command.muted);
				break;
			case "video":
				await this.session(command.callId).setVideo(command.enabled, {
					width: command.width ?? 640,
					height: command.height ?? 480,
					fps: command.fps ?? 15,
				});
				break;
			case "keyframe":
				this.session(command.callId).requestKeyframe();
				break;
		}
		this.send({ type: "ok", ref: command.ref });
	}

	/**
	 * A softphone dials phone numbers. WhatsApp is asked for the account
	 * behind one, which also corrects a number typed in a form it no longer
	 * uses, such as a Brazilian mobile with or without its ninth digit.
	 */
	private async resolvePeer(to: string): Promise<string> {
		if (to.includes("@")) return to;
		const digits = to.replace(/\D/g, "");
		if (!digits) throw new Error(`Not a phone number or id: ${to}`);
		const contact = await this.adapter.getContact(`${digits}@user`);
		if (!contact) throw new Error(`${to} is not on WhatsApp`);
		return contact.id;
	}

	private session(callId: string): BridgeCallSession {
		const session = this.sessions.get(callId);
		if (!session) throw new Error(`No call ${callId} on this line`);
		return session;
	}

	private adopt(
		call: Call,
		direction: "incoming" | "outgoing",
		peer: string,
		ref?: string,
	): void {
		const stream = this.nextStream++ & 0xffff;
		const session = new BridgeCallSession(
			call,
			stream,
			direction,
			peer,
			this.media,
			{
				event: (event) => this.send(event),
				media: (frame) => this.sendMedia(frame),
			},
			() => this.onEnded(session),
		);
		this.sessions.set(call.id, session);
		this.logger.log(
			`[${this.client}] ${direction === "incoming" ? "Answered" : "Placed"} call ${call.id} with ${peer}`,
		);
		this.emit("callStarted", session.info);
		session.report = setInterval(
			() =>
				this.logger.debug(
					`[${this.client}] Call ${call.id} ${call.state.status}: ${describe(session.stats)}`,
				),
			10_000,
		);
		this.send({ type: "call", ref, call: session.info });
	}

	private onEnded(session: BridgeCallSession): void {
		clearInterval(session.report);
		this.sessions.delete(session.call.id);
		this.logger.log(
			`[${this.client}] Call ${session.call.id} ended (${JSON.stringify(session.call.state.endReason ?? {})}): ${describe(session.stats)}`,
		);
		this.emit("callEnded", {
			...session.info,
			reason: session.call.state.endReason,
			stats: { ...session.stats },
		});
	}

	private onMedia(data: Uint8Array): void {
		const frame = decodeBridgeFrame(
			Buffer.from(data.buffer, data.byteOffset, data.byteLength),
		);
		if (!frame) return;
		for (const session of this.sessions.values()) {
			if (session.stream !== frame.stream) continue;
			if (frame.kind === BridgeMediaKind.Audio) session.audio(frame.payload);
			else session.video(frame.payload);
			return;
		}
	}

	private send(event: BridgeEvent): void {
		if (this.closed || !this.transport.isOpen()) return;
		this.transport.sendText(JSON.stringify(event));
	}

	private sendMedia(frame: Buffer): void {
		if (this.closed || !this.transport.isOpen()) return;
		// A program that cannot keep up loses media rather than gaining delay.
		const limit = this.options.maxBufferedBytes ?? 1024 * 1024;
		if ((this.transport.bufferedBytes?.() ?? 0) > limit) {
			this.logger.debug(
				`[${this.client}] Dropping media: the program is behind`,
			);
			return;
		}
		this.transport.sendBinary(frame);
	}
}

function describe(stats: VoipLineStats): string {
	const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
	return [
		`audio in ${seconds(stats.audioInMs)}`,
		`out ${seconds(stats.audioOutMs)}`,
		`video in ${stats.videoInFrames}`,
		`out ${stats.videoOutFrames}`,
		`held ${stats.videoHeldFrames}`,
	].join(", ");
}
