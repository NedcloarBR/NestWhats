/** What {@link SocketHealthCheck} watches: Baileys' WebSocket wrapper. */
export interface WatchedSocket {
	readonly isOpen: boolean;
}

/**
 * Polls a socket that should be open and calls `onDead` once it has been
 * found closed `failures` times in a row.
 *
 * Baileys notices a dead connection through its keepalive, but a WebSocket can
 * end without a close event reaching it, and then the client looks connected
 * while nothing arrives. Consecutive checks keep a single bad reading from
 * tearing down a working connection.
 */
export class SocketHealthCheck {
	private timer?: NodeJS.Timeout;
	private misses = 0;

	public constructor(
		private readonly intervalMs: number,
		private readonly failures: number,
		private readonly onDead: () => void,
	) {}

	public start(ws: WatchedSocket): void {
		this.stop();
		if (this.intervalMs <= 0) return;
		this.timer = setInterval(() => this.check(ws), this.intervalMs);
		this.timer.unref?.();
	}

	public stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = undefined;
		this.misses = 0;
	}

	private check(ws: WatchedSocket): void {
		if (ws.isOpen) {
			this.misses = 0;
			return;
		}
		this.misses++;
		if (this.misses < this.failures) return;
		this.stop();
		this.onDead();
	}
}
