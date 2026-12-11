const RATE = 16000;
/** 20 ms of audio per frame sent to the bridge. */
const FRAME = RATE / 50;

/**
 * Opens the microphone and the speaker for one call.
 *   onFrame(pcm, timestamp)  Int16Array of 20 ms to send
 *   onLevels({ mic, peer })  levels from 0 to 1, ten times a second
 *   onStats({ gaps, skippedMs, queuedMs })  playback health
 */
export async function startAudio({ onFrame, onLevels, onStats }) {
	const context = new AudioContext({ sampleRate: RATE });
	await context.audioWorklet.addModule(
		new URL("./worklets.js", import.meta.url),
	);
	const mic = await navigator.mediaDevices.getUserMedia({
		audio: {
			echoCancellation: true,
			noiseSuppression: true,
			autoGainControl: true,
			channelCount: 1,
		},
	});

	const capture = new AudioWorkletNode(context, "capture");
	const playback = new AudioWorkletNode(context, "playback");
	context.createMediaStreamSource(mic).connect(capture);
	playback.connect(context.destination);

	const levels = { mic: 0, peer: 0 };
	let frame = new Int16Array(FRAME);
	let filled = 0;
	let sent = 0;

	capture.port.onmessage = ({ data }) => {
		if (data.level !== undefined) {
			levels.mic = data.level;
			return;
		}
		for (const sample of data.samples) {
			frame[filled++] = Math.max(-1, Math.min(1, sample)) * 32767;
			if (filled < FRAME) continue;
			onFrame(frame, sent);
			sent += FRAME;
			frame = new Int16Array(FRAME);
			filled = 0;
		}
	};
	playback.port.onmessage = ({ data }) => {
		levels.peer = data.level;
		onLevels({ ...levels });
		onStats(data);
	};

	return {
		play(bytes) {
			playback.port.postMessage(new Int16Array(bytes.slice().buffer));
		},
		stop() {
			for (const track of mic.getTracks()) track.stop();
			context.close();
		},
	};
}
