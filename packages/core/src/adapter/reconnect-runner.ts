import type { DisconnectReason } from "./disconnect-reason.js";
import {
	type ReconnectContext,
	ReconnectPolicy,
	type ReconnectPolicyOptions,
} from "./reconnect-policy.js";
import type { ReconnectQueue } from "./reconnect-queue.js";

/** What {@link ReconnectRunner} needs from the client it is reviving. */
export interface ReconnectRunnerHooks {
	/** How to bring the client back — normally `adapter.initialize()`. */
	reconnect(): Promise<void>;
	/** False when the client recovered on its own while the timer was pending. */
	isStillDown(): boolean;
	onAttempt?(attempt: number, delayMs: number, reason?: DisconnectReason): void;
	onGiveUp?(reason: string): void;
	onError?(err: unknown, attempt: number): void;
}

/**
 * Runs a `ReconnectPolicy` against a real client: one timer at a time, and
 * nothing fired for a client that came back while the timer was pending.
 *
 * Opt-in, because platforms differ on who owns reconnection. Libraries that
 * reconnect internally should keep doing it and leave this off; the ones that
 * simply stop — whatsapp-web.js among them — need someone to call `initialize`
 * again, and that is this.
 *
 * With a {@link ReconnectQueue}, an attempt waits for a free place and keeps it
 * until {@link settled} is called, so clients that dropped together do not all
 * reconnect at once.
 */
export class ReconnectRunner {
	private readonly policy: ReconnectPolicy;
	private timer?: NodeJS.Timeout;
	private release?: () => void;

	public constructor(
		private readonly hooks: ReconnectRunnerHooks,
		options: ReconnectPolicyOptions = {},
		private readonly queue?: ReconnectQueue,
	) {
		this.policy = new ReconnectPolicy(options);
	}

	/** Call on every drop. */
	public schedule(reason?: DisconnectReason, context?: ReconnectContext): void {
		if (this.timer) return;

		const decision = this.policy.next(reason, context);
		if (!decision.retry) {
			this.hooks.onGiveUp?.(decision.reason ?? "no retry");
			return;
		}

		const attempt = this.policy.attempt;
		this.hooks.onAttempt?.(attempt, decision.delayMs, reason);
		this.timer = setTimeout(() => {
			this.timer = undefined;
			void this.run(attempt);
		}, decision.delayMs);
		this.timer.unref?.();
	}

	/**
	 * Call when the attempt reached an outcome — up, waiting to be
	 * authenticated, or down again — to give its place in the queue to the next
	 * client.
	 */
	public settled(): void {
		const release = this.release;
		this.release = undefined;
		release?.();
	}

	/** Call when the client is up: cancels a pending attempt and clears the backoff. */
	public succeeded(): void {
		this.cancel();
		this.policy.reset();
	}

	public cancel(): void {
		this.settled();
		if (!this.timer) return;
		clearTimeout(this.timer);
		this.timer = undefined;
	}

	private async run(attempt: number): Promise<void> {
		const reconnect = async (): Promise<void> => {
			if (!this.hooks.isStillDown()) return;
			const outcome = this.queue
				? new Promise<void>((resolve) => {
						this.release = resolve;
					})
				: undefined;
			await this.hooks.reconnect();
			await outcome;
		};
		try {
			await (this.queue ? this.queue.run(reconnect) : reconnect());
		} catch (err: unknown) {
			this.release = undefined;
			this.hooks.onError?.(err, attempt);
		}
	}
}
