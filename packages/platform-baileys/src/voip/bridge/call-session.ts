import type {
	AudioPlayer,
	AudioResource,
	Call,
	CallState,
	ReceivedVideoFrame,
	VideoPlayer,
	VideoResource,
} from "baileys-voip";
import { toCanonicalJid } from "../../structures/jid.js";
import { LiveStream } from "./live-stream.js";
import {
	BRIDGE_AUDIO,
	type BridgeCallDirection,
	type BridgeCallInfo,
	type BridgeEvent,
	BridgeMediaKind,
	encodeBridgeFrame,
} from "./protocol.js";

/** The parts of `baileys-voip` a session builds players and resources with. */
export interface MediaFactory {
	createAudioPlayer(): AudioPlayer;
	createAudioResource(input: LiveStream): AudioResource;
	createVideoPlayer(): VideoPlayer;
	createVideoResource(
		input: LiveStream,
		size: { width: number; height: number; fps: number },
	): VideoResource;
}

/** Audio queued from the program before the oldest is dropped: 300 ms. */
const MAX_AUDIO_QUEUE = BRIDGE_AUDIO.sampleRate * 2 * 0.3;
/** Video is never trimmed mid-stream (a lost frame breaks the picture until the next keyframe). */
const MAX_VIDEO_QUEUE = 8 * 1024 * 1024;

/** What a session has carried so far, for logs and diagnostics. */
export interface VoipLineStats {
	/** Milliseconds of audio received from the program. */
	audioInMs: number;
	/** Milliseconds of the call's audio handed to the program. */
	audioOutMs: number;
	videoInFrames: number;
	videoOutFrames: number;
	/** Video frames from the call held back while waiting for a keyframe. */
	videoHeldFrames: number;
}

export interface SessionOutput {
	event(event: BridgeEvent): void;
	media(frame: Buffer): void;
}

/**
 * One call handed to one program: the program's audio and video go into the
 * call, the call's come out to the program, and its state changes are
 * reported until it ends.
 */
export class BridgeCallSession {
	private readonly audioIn = new LiveStream(MAX_AUDIO_QUEUE);
	private readonly player: AudioPlayer;
	private videoIn?: LiveStream;
	private videoPlayer?: VideoPlayer;
	private samplesOut = 0;
	private sentKeyframe = false;
	private upgradeFrom?: string;
	private closed = false;
	/** The line's periodic report on this call. */
	public report?: NodeJS.Timeout;
	public readonly stats: VoipLineStats = {
		audioInMs: 0,
		audioOutMs: 0,
		videoInFrames: 0,
		videoOutFrames: 0,
		videoHeldFrames: 0,
	};

	public constructor(
		public readonly call: Call,
		public readonly stream: number,
		private readonly direction: BridgeCallDirection,
		private readonly peer: string,
		private readonly media: MediaFactory,
		private readonly out: SessionOutput,
		private readonly onEnded: () => void,
	) {
		this.player = media.createAudioPlayer();
		this.player.play(media.createAudioResource(this.audioIn));
		call.subscribe(this.player);
		this.wire();
	}

	public get info(): BridgeCallInfo {
		return {
			callId: this.call.id,
			stream: this.stream,
			direction: this.direction,
			peer: this.peer,
			status: this.call.state.status,
			video: this.call.videoEnabled,
		};
	}

	public audio(payload: Uint8Array): void {
		if (this.closed) return;
		this.stats.audioInMs += bytesToMs(payload.byteLength);
		this.audioIn.feed(Buffer.from(payload));
	}

	public video(payload: Uint8Array): void {
		if (this.closed || !this.videoIn) return;
		this.stats.videoInFrames++;
		this.videoIn.feed(Buffer.from(payload));
	}

	public mute(muted: boolean): void {
		if (muted) this.player.pause();
		else this.player.unpause();
	}

	/** Starts sending the program's video, or stops it. */
	public async setVideo(
		enabled: boolean,
		size: { width: number; height: number; fps: number },
	): Promise<void> {
		if (!enabled) {
			await this.call.stopVideo();
			this.stopVideoInput();
			return;
		}
		this.startVideoInput(size);
		if (this.upgradeFrom) {
			this.upgradeFrom = undefined;
			await this.call.acceptVideo({ fps: size.fps });
		} else if (!this.call.videoEnabled) {
			const states = this.call.videoStates;
			if (states?.local === "stopped") {
				await this.call.resumeVideo({ fps: size.fps });
			} else {
				await this.call.startVideo({ fps: size.fps });
			}
		}
	}

	public requestKeyframe(): void {
		this.call.requestKeyframe();
	}

	public async hangup(): Promise<void> {
		await this.call.hangup();
	}

	/** Lets go of the call's media without hanging it up. */
	public close(): void {
		if (this.closed) return;
		this.closed = true;
		this.player.stop();
		this.audioIn.end();
		this.stopVideoInput();
	}

	private wire(): void {
		const call = this.call;
		call.on("stateChange", (_from: CallState, to: CallState) => {
			this.out.event({
				type: "state",
				callId: call.id,
				stream: this.stream,
				status: to.status,
				reason: to.endReason,
			});
			if (to.status === "ended") {
				this.close();
				this.onEnded();
			}
		});

		call.receiver.subscribe().on("data", (pcm: Buffer) => {
			this.out.media(
				encodeBridgeFrame({
					kind: BridgeMediaKind.Audio,
					stream: this.stream,
					keyframe: false,
					timestamp: this.samplesOut,
					payload: pcm,
				}),
			);
			this.samplesOut += pcm.length / 2;
			this.stats.audioOutMs += bytesToMs(pcm.length);
		});
		call.receiver.speaking.on("start", (jid: string) =>
			this.out.event({
				type: "speaking",
				callId: call.id,
				who: toCanonicalJid(jid),
			}),
		);

		call.videoReceiver.on("frame", (frame: ReceivedVideoFrame) =>
			this.forwardVideo(frame),
		);
		call.on("videoUpgradeRequest", (jid: string) => {
			this.upgradeFrom = jid;
			this.out.event({
				type: "videoRequest",
				callId: call.id,
				from: toCanonicalJid(jid),
			});
		});
		call.on("keyframeNeeded", () =>
			this.out.event({ type: "keyframeNeeded", callId: call.id }),
		);
	}

	/** Holds frames back until a keyframe, so the program's decoder can start. */
	private forwardVideo(frame: ReceivedVideoFrame): void {
		if (!this.sentKeyframe) {
			if (!frame.keyframe) {
				this.stats.videoHeldFrames++;
				this.call.requestKeyframe();
				return;
			}
			this.sentKeyframe = true;
		}
		this.stats.videoOutFrames++;
		this.out.media(
			encodeBridgeFrame({
				kind: BridgeMediaKind.Video,
				stream: this.stream,
				keyframe: frame.keyframe,
				orientation: frame.orientation,
				timestamp: frame.timestamp,
				payload: frame.data,
			}),
		);
	}

	private startVideoInput(size: {
		width: number;
		height: number;
		fps: number;
	}): void {
		this.stopVideoInput();
		this.videoIn = new LiveStream(MAX_VIDEO_QUEUE);
		this.videoPlayer ??= this.media.createVideoPlayer();
		this.videoPlayer.play(this.media.createVideoResource(this.videoIn, size));
		this.call.subscribe(this.videoPlayer);
	}

	private stopVideoInput(): void {
		this.videoPlayer?.stop();
		this.videoIn?.end();
		this.videoIn = undefined;
	}
}

function bytesToMs(bytes: number): number {
	return (bytes / 2 / BRIDGE_AUDIO.sampleRate) * 1000;
}

/** Builds the media factory from `baileys-voip`, loaded on first use. */
export async function loadMediaFactory(): Promise<MediaFactory> {
	const voip = await import("baileys-voip");
	return {
		createAudioPlayer: () => voip.createAudioPlayer(),
		createAudioResource: (input) =>
			voip.createAudioResource(input, { inputType: voip.StreamType.Raw }),
		createVideoPlayer: () => voip.createVideoPlayer(),
		createVideoResource: (input, size) =>
			voip.createVideoResource(input, {
				...size,
				inputType: voip.VideoStreamType.H264,
			}),
	};
}
