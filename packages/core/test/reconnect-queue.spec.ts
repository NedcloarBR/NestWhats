import { afterEach, describe, expect, it, vi } from "vitest";
import { ReconnectQueue } from "../src/adapter/reconnect-queue.js";

function deferred(): { promise: Promise<void>; resolve: () => void } {
	let resolve!: () => void;
	const promise = new Promise<void>((r) => {
		resolve = r;
	});
	return { promise, resolve };
}

afterEach(() => {
	vi.useRealTimers();
});

describe("ReconnectQueue", () => {
	it("rejects a concurrency below 1", () => {
		expect(() => new ReconnectQueue({ concurrency: 0 })).toThrow(RangeError);
	});

	it("runs at most `concurrency` tasks at once, in order", async () => {
		const queue = new ReconnectQueue({ concurrency: 2 });
		const tasks = [deferred(), deferred(), deferred()];
		const started: number[] = [];
		const runs = tasks.map((task, i) =>
			queue.run(() => {
				started.push(i);
				return task.promise;
			}),
		);

		await Promise.resolve();
		expect(started).toEqual([0, 1]);
		expect(queue.pending).toBe(1);

		tasks[0].resolve();
		await runs[0];
		await Promise.resolve();
		expect(started).toEqual([0, 1, 2]);

		tasks[1].resolve();
		tasks[2].resolve();
		await Promise.all(runs);
		expect(queue.active).toBe(0);
	});

	it("frees the place when a task fails", async () => {
		const queue = new ReconnectQueue({ concurrency: 1 });
		await expect(
			queue.run(() => Promise.reject(new Error("boom"))),
		).rejects.toThrow("boom");
		expect(queue.active).toBe(0);
	});

	it("frees the place after slotTimeoutMs even if the task never settles", async () => {
		vi.useFakeTimers();
		const queue = new ReconnectQueue({ concurrency: 1, slotTimeoutMs: 1_000 });
		const stuck = queue.run(() => new Promise<void>(() => undefined));
		const next = vi.fn(() => Promise.resolve());
		const second = queue.run(next);

		await vi.advanceTimersByTimeAsync(999);
		expect(next).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		await stuck;
		await second;
		expect(next).toHaveBeenCalledOnce();
	});
});
