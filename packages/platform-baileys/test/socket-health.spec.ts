import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SocketHealthCheck } from "../src/socket-health.js";

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("SocketHealthCheck", () => {
	it("reports a socket that stays closed for `failures` checks", () => {
		const onDead = vi.fn();
		const check = new SocketHealthCheck(1_000, 3, onDead);
		check.start({ isOpen: false });

		vi.advanceTimersByTime(2_000);
		expect(onDead).not.toHaveBeenCalled();

		vi.advanceTimersByTime(1_000);
		expect(onDead).toHaveBeenCalledOnce();

		vi.advanceTimersByTime(10_000);
		expect(onDead).toHaveBeenCalledOnce();
	});

	it("starts the count over when the socket is open again", () => {
		const onDead = vi.fn();
		const ws = { isOpen: false };
		const check = new SocketHealthCheck(1_000, 2, onDead);
		check.start(ws);

		vi.advanceTimersByTime(1_000);
		ws.isOpen = true;
		vi.advanceTimersByTime(1_000);
		ws.isOpen = false;
		vi.advanceTimersByTime(1_000);
		expect(onDead).not.toHaveBeenCalled();

		vi.advanceTimersByTime(1_000);
		expect(onDead).toHaveBeenCalledOnce();
	});

	it("does nothing with an interval of 0", () => {
		const onDead = vi.fn();
		const check = new SocketHealthCheck(0, 1, onDead);
		check.start({ isOpen: false });
		vi.advanceTimersByTime(60_000);
		expect(onDead).not.toHaveBeenCalled();
	});

	it("stops checking after stop()", () => {
		const onDead = vi.fn();
		const check = new SocketHealthCheck(1_000, 1, onDead);
		check.start({ isOpen: false });
		check.stop();
		vi.advanceTimersByTime(5_000);
		expect(onDead).not.toHaveBeenCalled();
	});
});
