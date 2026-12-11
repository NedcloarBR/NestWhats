/**
 * The wire format between the VoIP bridge and an external program — a
 * softphone, a contact-centre client, a recorder. It names no platform: a
 * program written against it does not care which adapter places the calls.
 *
 * Control travels as JSON text frames; media as binary frames, each a
 * {@link BRIDGE_HEADER_BYTES}-byte header followed by the payload.
 */

export const BRIDGE_PROTOCOL_VERSION = 1;

/** Audio in both directions: signed 16-bit little-endian PCM, mono, 16 kHz. */
export const BRIDGE_AUDIO = {
	format: "s16le",
	sampleRate: 16_000,
	channels: 1,
} as const;

/** Video in both directions: H.264 access units in Annex-B, one per frame. */
export const BRIDGE_VIDEO = { codec: "h264", format: "annexb" } as const;

export type BridgeCallDirection = "incoming" | "outgoing";

/** What a program sends. `ref` is echoed on the reply, to match the two. */
export type BridgeCommand =
	| { type: "call"; ref?: string; to: string; video?: boolean }
	| { type: "accept"; ref?: string; callId: string; video?: boolean }
	| { type: "reject"; ref?: string; callId: string }
	| { type: "hangup"; ref?: string; callId: string }
	| { type: "mute"; ref?: string; callId: string; muted: boolean }
	| {
			type: "video";
			ref?: string;
			callId: string;
			enabled: boolean;
			/** Size of the frames the program will send; needed to turn video on. */
			width?: number;
			height?: number;
			fps?: number;
	  }
	| { type: "keyframe"; ref?: string; callId: string };

/** A call the program can act on, as the bridge describes it. */
export interface BridgeCallInfo {
	callId: string;
	/** Identifies this call's binary media frames. */
	stream: number;
	direction: BridgeCallDirection;
	/** The other side: a contact id, or a group id for a group call. */
	peer: string;
	status: string;
	video: boolean;
}

/** What the bridge sends. */
export type BridgeEvent =
	| {
			type: "hello";
			protocol: typeof BRIDGE_PROTOCOL_VERSION;
			client: string;
			audio: typeof BRIDGE_AUDIO;
			video: typeof BRIDGE_VIDEO;
			calls: BridgeCallInfo[];
	  }
	| {
			type: "incoming";
			callId: string;
			from: string;
			/** The caller's phone number, when the platform shares it. */
			phone?: string;
			name?: string;
			video: boolean;
			group?: string;
	  }
	| { type: "call"; ref?: string; call: BridgeCallInfo }
	| {
			type: "state";
			callId: string;
			stream: number;
			status: string;
			/** Set once `status` is `ended`. */
			reason?: unknown;
	  }
	| { type: "speaking"; callId: string; who: string }
	| { type: "videoRequest"; callId: string; from: string }
	| { type: "keyframeNeeded"; callId: string }
	| {
			/** Rang, but this device has no room for it: it keeps ringing elsewhere. */
			type: "refused";
			callId: string;
			from: string;
	  }
	| { type: "missed"; callId: string; from: string; reason: string }
	| { type: "elsewhere"; callId: string; from: string; outcome: string }
	| { type: "ok"; ref?: string }
	| { type: "error"; ref?: string; message: string; reason?: string };

export enum BridgeMediaKind {
	Audio = 1,
	Video = 2,
}

export const BRIDGE_HEADER_BYTES = 8;

/** Set on a video frame that is a keyframe. */
export const BRIDGE_FLAG_KEYFRAME = 1;
/** Bits 1–2 of the flags: the sender's camera rotation, in quarter turns clockwise. */
const ORIENTATION_SHIFT = 1;

export interface BridgeMediaFrame {
	kind: BridgeMediaKind;
	stream: number;
	keyframe: boolean;
	/** Video only: how far to rotate the picture clockwise to show it upright (0, 90, 180, 270). */
	orientation?: number;
	/** 90 kHz for video; a running sample count for audio. */
	timestamp: number;
	payload: Uint8Array;
}

export function encodeBridgeFrame(frame: BridgeMediaFrame): Buffer {
	const out = Buffer.allocUnsafe(BRIDGE_HEADER_BYTES + frame.payload.length);
	out.writeUInt8(frame.kind, 0);
	const turns = Math.round((frame.orientation ?? 0) / 90) & 3;
	out.writeUInt8(
		(frame.keyframe ? BRIDGE_FLAG_KEYFRAME : 0) | (turns << ORIENTATION_SHIFT),
		1,
	);
	out.writeUInt16BE(frame.stream, 2);
	out.writeUInt32BE(frame.timestamp >>> 0, 4);
	out.set(frame.payload, BRIDGE_HEADER_BYTES);
	return out;
}

/** Undefined when the buffer is too short or the kind is unknown. */
export function decodeBridgeFrame(data: Buffer): BridgeMediaFrame | undefined {
	if (data.length < BRIDGE_HEADER_BYTES) return undefined;
	const kind = data.readUInt8(0);
	if (kind !== BridgeMediaKind.Audio && kind !== BridgeMediaKind.Video)
		return undefined;
	const flags = data.readUInt8(1);
	return {
		kind,
		keyframe: (flags & BRIDGE_FLAG_KEYFRAME) !== 0,
		orientation: ((flags >> ORIENTATION_SHIFT) & 3) * 90,
		stream: data.readUInt16BE(2),
		timestamp: data.readUInt32BE(4),
		payload: data.subarray(BRIDGE_HEADER_BYTES),
	};
}

const COMMANDS = new Set<BridgeCommand["type"]>([
	"call",
	"accept",
	"reject",
	"hangup",
	"mute",
	"video",
	"keyframe",
]);

/** Parses a text frame; undefined when it is not a command this version knows. */
export function parseBridgeCommand(text: string): BridgeCommand | undefined {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (typeof value !== "object" || value === null) return undefined;
	const type = (value as { type?: unknown }).type;
	return typeof type === "string" && COMMANDS.has(type as BridgeCommand["type"])
		? (value as BridgeCommand)
		: undefined;
}
