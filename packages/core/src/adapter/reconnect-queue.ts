/** How many clients may reconnect at once; set once, for the whole module. */
export interface ReconnectQueueOptions {
	/**
	 * Clients reconnecting at the same time. A network blip drops every client
	 * together, and reconnecting all of them in the same second looks like
	 * abuse to the platform. Defaults to 4.
	 */
	concurrency?: number;
	/**
	 * How long one reconnect may hold its place before the next one starts,
	 * in ms. A reconnect holds it until the client is up, asks to be
	 * authenticated or drops again. Defaults to 20000.
	 */
	slotTimeoutMs?: number;
}

/**
 * Lets a limited number of reconnects run at once, shared by every client, so
 * a drop that hits them all comes back in waves instead of in one burst.
 */
export class ReconnectQueue {
	private readonly options: Required<ReconnectQueueOptions>;
	private running = 0;
	private readonly waiting: Array<() => void> = [];

	public constructor(options: ReconnectQueueOptions = {}) {
		this.options = {
			concurrency: options.concurrency ?? 4,
			slotTimeoutMs: options.slotTimeoutMs ?? 20_000,
		};
		if (
			!Number.isInteger(this.options.concurrency) ||
			this.options.concurrency < 1
		) {
			throw new RangeError(
				`reconnect.concurrency must be an integer of at least 1, got ${this.options.concurrency}`,
			);
		}
	}

	public get active(): number {
		return this.running;
	}

	public get pending(): number {
		return this.waiting.length;
	}

	/**
	 * Runs `task` once a place is free. The place is given up when the task
	 * settles or `slotTimeoutMs` passes, whichever comes first; the task itself
	 * is not cancelled.
	 */
	public async run(task: () => Promise<void>): Promise<void> {
		await this.acquire();
		let timer: NodeJS.Timeout | undefined;
		const timeout = new Promise<void>((resolve) => {
			timer = setTimeout(resolve, this.options.slotTimeoutMs);
			timer.unref?.();
		});
		try {
			await Promise.race([task(), timeout]);
		} finally {
			clearTimeout(timer);
			this.release();
		}
	}

	private acquire(): Promise<void> {
		if (this.running < this.options.concurrency) {
			this.running++;
			return Promise.resolve();
		}
		return new Promise((resolve) => this.waiting.push(resolve));
	}

	private release(): void {
		const next = this.waiting.shift();
		if (next) {
			next();
			return;
		}
		this.running--;
	}
}
