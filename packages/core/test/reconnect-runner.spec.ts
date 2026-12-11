import { describe, expect, it, vi } from "vitest";
import { DisconnectKind } from "../src/adapter/disconnect-reason.js";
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
