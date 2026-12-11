// Runs on the audio thread. The context runs at 16 kHz, the rate the bridge
// speaks, so no resampling happens here.

const LEVEL_EVERY = sampleRate / 10;

function rms(samples) {
	let sum = 0;
	for (const v of samples) sum += v * v;
	return Math.sqrt(sum / samples.length);
}

/** Hands the microphone's samples to the page, with its level ten times a second. */
class Capture extends AudioWorkletProcessor {
	#energy = 0;
	#count = 0;

	process([input]) {
		const samples = input[0];
		if (!samples) return true;
		this.port.postMessage({ samples: samples.slice() });
		this.#energy += rms(samples) ** 2 * samples.length;
		this.#count += samples.length;
		if (this.#count >= LEVEL_EVERY) {
			this.port.postMessage({ level: Math.sqrt(this.#energy / this.#count) });
			this.#energy = 0;
			this.#count = 0;
		}
		return true;
	}
}

/**
 * Plays the call's audio through a jitter buffer. WhatsApp delivers audio in
 * bursts, so playback waits for 120 ms queued before starting, and again
 * after running dry; past 400 ms queued it skips ahead to keep delay low.
 */
class Playback extends AudioWorkletProcessor {
	#queue = new Float32Array(sampleRate);
	#read = 0;
	#size = 0;
	#playing = false;
	#gaps = 0;
	#skipped = 0;
	#energy = 0;
	#count = 0;

	constructor() {
		super();
		this.port.onmessage = ({ data }) => this.#push(data);
	}

	#push(pcm) {
		const queue = this.#queue;
		for (const sample of pcm) {
			if (this.#size === queue.length) this.#drop(1);
			queue[(this.#read + this.#size) % queue.length] = sample / 32768;
			this.#size++;
		}
		if (this.#size > sampleRate * 0.4) {
			const skip = this.#size - sampleRate * 0.2;
			this.#drop(skip);
			this.#skipped += skip;
		}
	}

	#drop(count) {
		this.#read = (this.#read + count) % this.#queue.length;
		this.#size -= count;
	}

	process(_inputs, [output]) {
		const out = output[0];
		out.fill(0);
		if (!this.#playing && this.#size >= sampleRate * 0.12) this.#playing = true;
		if (this.#playing) {
			for (let i = 0; i < out.length; i++) {
				if (this.#size === 0) {
					this.#playing = false;
					this.#gaps++;
					break;
				}
				out[i] = this.#queue[this.#read];
				this.#drop(1);
			}
		}
		this.#report(out);
		return true;
	}

	#report(out) {
		this.#energy += rms(out) ** 2 * out.length;
		this.#count += out.length;
		if (this.#count < LEVEL_EVERY) return;
		this.port.postMessage({
			level: Math.sqrt(this.#energy / this.#count),
			gaps: this.#gaps,
			skippedMs: Math.round((this.#skipped / sampleRate) * 1000),
			queuedMs: Math.round((this.#size / sampleRate) * 1000),
		});
		this.#energy = 0;
		this.#count = 0;
	}
}

registerProcessor("capture", Capture);
registerProcessor("playback", Playback);
