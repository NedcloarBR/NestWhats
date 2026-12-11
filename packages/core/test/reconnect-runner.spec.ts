import { describe, expect, it, vi } from "vitest";
import { DisconnectKind } from "../src/adapter/disconnect-reason.js";
import { ReconnectQueue } from "../src/adapter/reconnect-queue.js";
import { ReconnectRunner } from "../src/adapter/reconnect-runner.js";

describe("ReconnectRunner", () => {
	it("hands the drop reason to onAttempt", () => {
		const onAttempt = vi.fn();
		const runner = new ReconnectRunner(
			{
				reconnect: () => Promise.resolve(),
				isStillDown: () => true,
				onAttempt,
			},
			{ jitter: 0 },
		);
		const reason = {
			kind: DisconnectKind.ConnectionLost,
			code: 408,
			message: "Connection was lost",
		};

		runner.schedule(reason);
		runner.cancel();

		expect(onAttempt).toHaveBeenCalledWith(1, expect.any(Number), reason);
	});
});

describe("ReconnectRunner with a queue", () => {
	it("holds the place until the attempt is settled", async () => {
		vi.useFakeTimers();
		const queue = new ReconnectQueue({ concurrency: 1 });
		const reconnects: string[] = [];
		const runner = (name: string) =>
			new ReconnectRunner(
				{
					reconnect: () => {
						reconnects.push(name);
						return Promise.resolve();
					},
					isStillDown: () => true,
				},
				{ jitter: 0, baseDelayMs: 10 },
				queue,
			);
		const first = runner("first");
		const second = runner("second");

		first.schedule();
		second.schedule();
		await vi.advanceTimersByTimeAsync(10);
		expect(reconnects).toEqual(["first"]);

		first.settled();
		await vi.advanceTimersByTimeAsync(0);
		expect(reconnects).toEqual(["first", "second"]);

		second.cancel();
		vi.useRealTimers();
	});

	it("skips the attempt when the client came back while it waited", async () => {
		vi.useFakeTimers();
		const queue = new ReconnectQueue({ concurrency: 1 });
		const reconnect = vi.fn(() => Promise.resolve());
		const runner = new ReconnectRunner(
			{ reconnect, isStillDown: () => false },
			{ jitter: 0, baseDelayMs: 10 },
			queue,
		);

		runner.schedule();
		await vi.advanceTimersByTimeAsync(10);
		expect(reconnect).not.toHaveBeenCalled();
		expect(queue.active).toBe(0);
		vi.useRealTimers();
	});
});
