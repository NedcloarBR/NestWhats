// The VoIP bridge's wire format: JSON text frames for commands and events,
// binary frames for media behind an 8-byte header.
//   byte 0     kind (1 audio, 2 video)
//   byte 1     flags: bit 0 keyframe, bits 1-2 rotation in quarter turns
//   bytes 2-3  stream id of the call, big-endian
//   bytes 4-7  timestamp: samples for audio, 90 kHz for video

export const MediaKind = { Audio: 1, Video: 2 };
const KEYFRAME = 1;

/**
 * Talks to the VoIP bridge. Dispatches `event` for every event that is not the
 * answer to a request, `media` for every media frame, and `close`.
 */
export class BridgeClient extends EventTarget {
	#ws;
	#refs = 0;
	#pending = new Map();

	get connected() {
		return this.#ws?.readyState === WebSocket.OPEN;
	}

	/**
	 * Opens the line at `url`, wherever the backend serves it, and resolves
	 * with the bridge's `hello`. Authenticating is the backend's business.
	 */
	connect(url) {
		const ws = new WebSocket(url);
		ws.binaryType = "arraybuffer";
		this.#ws = ws;

		return new Promise((resolve, reject) => {
			let greeted = false;
			ws.onmessage = ({ data }) => {
				if (typeof data !== "string") return this.#media(data);
				const event = JSON.parse(data);
				if (!greeted && event.type === "hello") {
					greeted = true;
					resolve(event);
					return;
				}
				this.#event(event);
			};
			ws.onclose = ({ code }) => {
				for (const { reject: fail } of this.#pending.values())
					fail(new Error("The line closed"));
				this.#pending.clear();
				if (!greeted)
					reject(
						new Error(`The backend closed the line (${code}) before it opened`),
					);
				else this.dispatchEvent(new CustomEvent("close", { detail: { code } }));
			};
		});
	}

	/** Sends a command; resolves with its `ok` or `call` answer, rejects with its `error`. */
	request(command) {
		const ref = String(++this.#refs);
		this.#ws.send(JSON.stringify({ ...command, ref }));
		return new Promise((resolve, reject) =>
			this.#pending.set(ref, { resolve, reject }),
		);
	}

	sendMedia(kind, stream, payload, { keyframe = false, timestamp = 0 } = {}) {
		if (!this.connected) return;
		const bytes = new Uint8Array(8 + payload.byteLength);
		const view = new DataView(bytes.buffer);
		view.setUint8(0, kind);
		view.setUint8(1, keyframe ? KEYFRAME : 0);
		view.setUint16(2, stream);
		view.setUint32(4, timestamp >>> 0);
		bytes.set(
			new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength),
			8,
		);
		this.#ws.send(bytes);
	}

	close() {
		this.#ws?.close();
	}

	#event(event) {
		const waiting = event.ref && this.#pending.get(event.ref);
		if (
			waiting &&
			(event.type === "ok" || event.type === "call" || event.type === "error")
		) {
			this.#pending.delete(event.ref);
			if (event.type === "error") waiting.reject(new Error(event.message));
			else waiting.resolve(event);
			return;
		}
		this.dispatchEvent(new CustomEvent("event", { detail: event }));
	}

	#media(buffer) {
		const view = new DataView(buffer);
		const flags = view.getUint8(1);
		this.dispatchEvent(
			new CustomEvent("media", {
				detail: {
					kind: view.getUint8(0),
					keyframe: (flags & KEYFRAME) !== 0,
					orientation: ((flags >> 1) & 3) * 90,
					stream: view.getUint16(2),
					timestamp: view.getUint32(4),
					payload: new Uint8Array(buffer, 8),
				},
			}),
		);
	}
}
