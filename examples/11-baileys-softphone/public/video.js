export const canUseVideo = "VideoEncoder" in window && "VideoDecoder" in window;

/** avc1.PPCCLL read from the stream's SPS, so the decoder matches what arrives. */
function codecFromSps(data) {
	for (let i = 0; i + 6 < data.length; i++) {
		if (
			data[i] === 0 &&
			data[i + 1] === 0 &&
			data[i + 2] === 1 &&
			(data[i + 3] & 0x1f) === 7
		) {
			const hex = (b) => b.toString(16).padStart(2, "0");
			return `avc1.${hex(data[i + 4])}${hex(data[i + 5])}${hex(data[i + 6])}`;
		}
	}
	return "avc1.42E01F";
}

/**
 * Decodes the other side's H.264 onto a canvas, turned upright. Starts on a
 * keyframe; after a decoder error it asks for a new one.
 */
export class RemoteVideo {
	#canvas;
	#context;
	#decoder;
	#orientation = 0;
	#onKeyframeNeeded;
	#onPicture;

	constructor(canvas, { onKeyframeNeeded, onPicture }) {
		this.#canvas = canvas;
		this.#context = canvas.getContext("2d");
		this.#onKeyframeNeeded = onKeyframeNeeded;
		this.#onPicture = onPicture;
	}

	push({ payload, keyframe, orientation, timestamp }) {
		if (!canUseVideo) return;
		this.#orientation = orientation;
		if (!this.#decoder) {
			if (!keyframe) return;
			this.#decoder = new VideoDecoder({
				output: (picture) => this.#draw(picture),
				error: () => {
					this.#decoder = undefined;
					this.#onKeyframeNeeded();
				},
			});
			this.#decoder.configure({
				codec: codecFromSps(payload),
				optimizeForLatency: true,
			});
		}
		this.#decoder.decode(
			new EncodedVideoChunk({
				type: keyframe ? "key" : "delta",
				timestamp: Math.round(timestamp / 0.09),
				data: payload,
			}),
		);
	}

	reset() {
		if (this.#decoder?.state === "configured") this.#decoder.close();
		this.#decoder = undefined;
		this.#context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
	}

	#draw(picture) {
		const canvas = this.#canvas;
		const turned = this.#orientation % 180 !== 0;
		const width = turned ? picture.displayHeight : picture.displayWidth;
		const height = turned ? picture.displayWidth : picture.displayHeight;
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		}
		const ctx = this.#context;
		ctx.save();
		ctx.translate(width / 2, height / 2);
		ctx.rotate((this.#orientation * Math.PI) / 180);
		ctx.drawImage(
			picture,
			-picture.displayWidth / 2,
			-picture.displayHeight / 2,
		);
		ctx.restore();
		picture.close();
		this.#onPicture();
	}
}

/**
 * Opens the camera and encodes it as H.264 Constrained Baseline in Annex-B,
 * the form WhatsApp takes and the bridge passes through.
 *   onChunk({ data, keyframe, timestamp })  timestamp in 90 kHz units
 */
export async function startCamera(preview, { width, height, fps }, onChunk) {
	const stream = await navigator.mediaDevices.getUserMedia({
		video: { width, height, frameRate: fps },
	});
	preview.srcObject = stream;
	await preview.play();

	const encoder = new VideoEncoder({
		output: (chunk) => {
			const data = new Uint8Array(chunk.byteLength);
			chunk.copyTo(data);
			onChunk({
				data,
				keyframe: chunk.type === "key",
				timestamp: Math.round(chunk.timestamp * 0.09),
			});
		},
		error: () => {},
	});
	encoder.configure({
		codec: "avc1.42E01F",
		width,
		height,
		bitrate: 600_000,
		framerate: fps,
		latencyMode: "realtime",
		avc: { format: "annexb" },
	});

	const canvas = new OffscreenCanvas(width, height);
	const ctx = canvas.getContext("2d");
	let frames = 0;
	let wantKeyframe = true;
	const timer = setInterval(() => {
		if (encoder.encodeQueueSize > 2) return;
		ctx.drawImage(preview, 0, 0, width, height);
		const picture = new VideoFrame(canvas, {
			timestamp: performance.now() * 1000,
		});
		// A keyframe every two seconds, and whenever the other side asks for one.
		encoder.encode(picture, {
			keyFrame: wantKeyframe || frames % (fps * 2) === 0,
		});
		picture.close();
		wantKeyframe = false;
		frames++;
	}, 1000 / fps);

	return {
		requestKeyframe() {
			wantKeyframe = true;
		},
		stop() {
			clearInterval(timer);
			if (encoder.state === "configured") encoder.close();
			for (const track of stream.getTracks()) track.stop();
			preview.srcObject = null;
		},
	};
}
