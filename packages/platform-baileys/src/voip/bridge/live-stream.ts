import { Readable } from "node:stream";

/**
 * A readable fed from the network, for media that must stay live: when the
 * consumer falls behind, the oldest data is dropped instead of piling up as
 * delay. Never ends until `end()`.
 */
export class LiveStream extends Readable {
	private readonly queue: Buffer[] = [];
	private queued = 0;
	private wanted = false;

	public constructor(private readonly maxQueuedBytes: number) {
		super();
	}

	public feed(chunk: Buffer): void {
		this.queue.push(chunk);
		this.queued += chunk.length;
		while (this.queued > this.maxQueuedBytes && this.queue.length > 1) {
			this.queued -= this.queue.shift()?.length ?? 0;
		}
		if (this.wanted) this.flush();
	}

	public end(): void {
		this.queue.length = 0;
		this.queued = 0;
		this.push(null);
	}

	public override _read(): void {
		this.wanted = true;
		this.flush();
	}

	private flush(): void {
		while (this.wanted && this.queue.length > 0) {
			const chunk = this.queue.shift() as Buffer;
			this.queued -= chunk.length;
			this.wanted = this.push(chunk);
		}
	}
}
