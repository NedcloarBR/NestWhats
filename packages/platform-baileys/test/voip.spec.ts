import { EventEmitter } from "node:events";
import { Logger } from "@nestjs/common";
import type { WASocket } from "baileys";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type BaileysCallEndedElsewhere,
	type BaileysMissedCall,
	VoipController,
} from "../src/voip/controller.js";
import {
	detectPackageManager,
	missingVoipMessage,
} from "../src/voip/dependencies.js";
import type { BaileysIncomingCall } from "../src/voip/incoming-call.js";
import {
	type BaileysVoipSetting,
	type Call,
	CallBudget,
	type CallManager,
	CallRefusedError,
} from "../src/voip/index.js";
import { resolveVoipOptions } from "../src/voip/options.js";

class FakeCall extends EventEmitter {
	public status = "ringing";
	public constructor(public readonly id: string) {
		super();
	}
	public async hangup(): Promise<void> {
		this.end();
	}
	public end(): void {
		if (this.status === "ended") return;
		const previous = { status: this.status };
		this.status = "ended";
		this.emit("stateChange", previous, { status: "ended" });
	}
}

class FakeManager extends EventEmitter {
	public destroyed = false;
	public readonly active = new Map<string, FakeCall>();
	public readonly ringing = new Map<string, unknown>();
	public readonly placed: FakeCall[] = [];
	public constructor(public readonly sock: unknown) {
		super();
	}
	public async place(jid: string): Promise<FakeCall> {
		const call = new FakeCall(`out-${jid}-${this.placed.length}`);
		this.placed.push(call);
		return call;
	}
	public async destroy(): Promise<void> {
		this.destroyed = true;
		for (const call of this.placed) call.end();
	}
}

function offer(overrides: Record<string, unknown> = {}) {
	const accepted: FakeCall[] = [];
	return {
		id: "in-1",
		from: "5511999998888:3@s.whatsapp.net",
		caller: "5511999998888@s.whatsapp.net",
		callerPn: undefined,
		isVideo: false,
		isGroup: false,
		groupJid: undefined,
		participants: [],
		accepted,
		reject: vi.fn(async () => {}),
		accept: vi.fn(async () => {
			const call = new FakeCall("in-1");
			accepted.push(call);
			return call;
		}),
		...overrides,
	};
}

function controller(
	setting: BaileysVoipSetting | undefined,
	installed: string[] = ["baileys-voip", "node-datachannel"],
) {
	const managers: FakeManager[] = [];
	const incoming: BaileysIncomingCall[] = [];
	const refused: BaileysIncomingCall[] = [];
	const missed: BaileysMissedCall[] = [];
	const elsewhere: BaileysCallEndedElsewhere[] = [];
	const errors: unknown[] = [];
	const logger = new Logger("test");
	vi.spyOn(logger, "error").mockImplementation(() => {});
	vi.spyOn(logger, "log").mockImplementation(() => {});
	const voip = new VoipController(
		setting,
		{
			incomingCall: (call) => incoming.push(call),
			callRefused: (call) => refused.push(call),
			missedCall: (call) => missed.push(call),
			callEndedElsewhere: (call) => elsewhere.push(call),
			groupCallNotice: () => {},
			voipError: (error) => errors.push(error),
		},
		logger,
		"",
		{
			resolve: (name) => installed.includes(name),
			load: async () =>
				({
					createCallManager: (sock: unknown) => {
						const manager = new FakeManager(sock);
						managers.push(manager);
						return manager;
					},
				}) as never,
		},
	);
	return { voip, managers, incoming, refused, missed, elsewhere, errors };
}

const sock = (name: string) => ({ name }) as unknown as WASocket;
const dial = (manager: CallManager): Promise<Call> =>
	(manager as unknown as FakeManager).place(
		"1@s.whatsapp.net",
	) as unknown as Promise<Call>;
const flush = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe("resolveVoipOptions", () => {
	it("reads every off spelling as off, and true as full", () => {
		expect(resolveVoipOptions(undefined)).toBeUndefined();
		expect(resolveVoipOptions(false)).toBeUndefined();
		expect(resolveVoipOptions("off")).toBeUndefined();
		expect(resolveVoipOptions({ mode: "off" })).toBeUndefined();
		expect(resolveVoipOptions(true)).toMatchObject({
			mode: "full",
			maxConcurrentCalls: 1,
			video: false,
		});
		expect(resolveVoipOptions("outgoing")?.mode).toBe("outgoing");
	});

	it("keeps the call manager's own options apart", () => {
		const dialRelay = vi.fn();
		const options = resolveVoipOptions({ dialRelay, maxConcurrentCalls: 2 });
		expect(options?.manager).toEqual({ dialRelay });
	});

	it("refuses a limit that is not a whole number", () => {
		expect(() => resolveVoipOptions({ maxConcurrentCalls: 0 })).toThrow(
			RangeError,
		);
		expect(() => new CallBudget(1.5)).toThrow(RangeError);
	});
});

describe("VoipController", () => {
	it("is off unless configured, and says so", async () => {
		const { voip } = controller(undefined);
		voip.attach(sock("a"));
		expect(voip.status).toMatchObject({ mode: "off", running: false });
		const failure = await voip.current().catch((err: unknown) => err);
		expect(failure).toBeInstanceOf(CallRefusedError);
		expect((failure as CallRefusedError).reason).toBe("off");
	});

	it("stays off and warns once when packages are missing", async () => {
		vi.stubEnv("npm_config_user_agent", "npm/10.9.0 node/v24.0.0");
		const warn = vi
			.spyOn(Logger.prototype, "warn")
			.mockImplementation(() => {});
		const first = controller(true, ["baileys-voip"]);
		controller(true, ["baileys-voip"]);

		expect(first.voip.status.mode).toBe("off");
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0][0]).toMatch(/npm i node-datachannel/);
		await expect(first.voip.enable(true)).rejects.toThrow(
			/npm i node-datachannel/,
		);
	});

	it("needs no node-datachannel with a dialRelay", () => {
		const { voip } = controller({ dialRelay: vi.fn() }, ["baileys-voip"]);
		expect(voip.status.mode).toBe("full");
	});

	it("in full mode, runs a manager per socket and re-emits its events", async () => {
		const { voip, managers, missed, elsewhere, errors } = controller(true);
		voip.attach(sock("a"));
		await voip.current();

		const from = { from: "5511999998888@s.whatsapp.net", timestamp: 10 };
		managers[0].emit("missed", "c1", "offline", from);
		managers[0].emit("endedElsewhere", "c2", "accepted", from);
		managers[0].emit("error", new Error("boom"));
		expect(missed).toEqual([
			{
				callId: "c1",
				reason: "offline",
				from: "5511999998888@user",
				timestamp: 10_000,
			},
		]);
		expect(elsewhere[0]).toMatchObject({ callId: "c2", outcome: "accepted" });
		expect(errors).toHaveLength(1);

		await voip.detach();
		voip.attach(sock("b"));
		await voip.current();
		expect(managers[0].destroyed).toBe(true);
		expect((managers[1].sock as { name: string }).name).toBe("b");
	});

	it("holds calls to maxConcurrentCalls and frees the place when one ends", async () => {
		const { voip, managers } = controller({ maxConcurrentCalls: 1 });
		voip.attach(sock("a"));

		await voip.place(dial);
		const full = await voip.place(dial).catch((err: unknown) => err);
		expect((full as CallRefusedError).reason).toBe("limit");
		expect(voip.status.activeCalls).toBe(1);

		managers[0].placed[0].end();
		await expect(voip.place(dial)).resolves.toBeDefined();
	});

	it("shares a budget between clients", async () => {
		const budget = new CallBudget(1);
		const a = controller({ maxConcurrentCalls: 3, budget });
		const b = controller({ maxConcurrentCalls: 3, budget });
		a.voip.attach(sock("a"));
		b.voip.attach(sock("b"));

		await a.voip.place(dial);
		await expect(b.voip.place(dial)).rejects.toThrow(/1 of 1 shared/);
		a.managers[0].placed[0].end();
		await expect(b.voip.place(dial)).resolves.toBeDefined();
		expect(budget.inUse).toBe(1);
	});

	it("refuses video unless the client allows it", async () => {
		const { voip } = controller(true);
		voip.attach(sock("a"));
		const failure = await voip
			.place(dial, { video: true })
			.catch((err: unknown) => err);
		expect((failure as CallRefusedError).reason).toBe("video");
		expect(voip.status.activeCalls).toBe(0);
	});

	it("hands offers over with canonical ids, and refuses them when full", async () => {
		const { voip, managers, incoming, refused } = controller(true);
		voip.attach(sock("a"));
		await voip.current();

		const first = offer();
		managers[0].emit("incoming", first);
		expect(incoming).toHaveLength(1);
		expect(incoming[0].caller).toBe("5511999998888@user");
		await incoming[0].accept();
		expect(first.accept).toHaveBeenCalled();

		managers[0].emit("incoming", offer({ id: "in-2" }));
		expect(refused).toHaveLength(1);
		await expect(refused[0].accept()).rejects.toBeInstanceOf(CallRefusedError);
		expect(first.reject).not.toHaveBeenCalled();
	});

	it("in outgoing mode, ignores offers and unloads the engine when idle", async () => {
		vi.useFakeTimers();
		const { voip, managers, incoming } = controller({
			mode: "outgoing",
			idleShutdownMs: 1000,
		});
		voip.attach(sock("a"));
		expect(managers).toHaveLength(0);

		const call = (await voip.place(dial)) as unknown as FakeCall;
		managers[0].emit("incoming", offer());
		expect(incoming).toHaveLength(0);

		await vi.advanceTimersByTimeAsync(5000);
		expect(managers[0].destroyed).toBe(false);

		call.end();
		await vi.advanceTimersByTimeAsync(1000);
		expect(managers[0].destroyed).toBe(true);
		expect(voip.status.running).toBe(false);
	});

	it("hangs up a call that reaches maxCallDurationMs", async () => {
		vi.useFakeTimers();
		const { voip } = controller({ maxCallDurationMs: 60_000 });
		voip.attach(sock("a"));
		const call = (await voip.place(dial)) as unknown as FakeCall;

		await vi.advanceTimersByTimeAsync(60_000);
		expect(call.status).toBe("ended");
		expect(voip.status.activeCalls).toBe(0);
	});

	it("keeps the configured limits when turned back on by mode", async () => {
		const { voip } = controller({
			mode: "full",
			maxConcurrentCalls: 3,
			video: true,
		});
		await voip.disable();
		await voip.enable(true);
		expect(voip.status).toMatchObject({
			mode: "full",
			maxConcurrentCalls: 3,
			video: true,
		});
		await voip.enable("outgoing");
		expect(voip.status).toMatchObject({
			mode: "outgoing",
			maxConcurrentCalls: 3,
		});
		await voip.enable({ mode: "full" });
		expect(voip.status).toMatchObject({ maxConcurrentCalls: 1, video: false });
	});

	it("turns on and off at runtime", async () => {
		const { voip, managers } = controller(undefined);
		voip.attach(sock("a"));
		await voip.enable("full");
		await flush();
		expect(voip.status).toMatchObject({ mode: "full", running: true });

		await voip.place(dial);
		await voip.disable();
		expect(managers[0].destroyed).toBe(true);
		expect(voip.status).toMatchObject({
			mode: "off",
			running: false,
			activeCalls: 0,
		});
	});
});

describe("detectPackageManager", () => {
	const none = () => false;

	it.each([
		["yarn/4.9.1 npm/? node/v24.0.0", "yarn"],
		["pnpm/10.0.0 npm/? node/v24.0.0", "pnpm"],
		["bun/1.2.0 npm/? node/v24.0.0", "bun"],
		["npm/10.9.0 node/v24.0.0", "npm"],
	] as const)("reads %s from the user agent", (agent, manager) => {
		expect(
			detectPackageManager({ npm_config_user_agent: agent }, "/app", none),
		).toBe(manager);
	});

	it("falls back to the lockfile in the working directory", () => {
		const has = (file: string) => (path: string) => path.endsWith(file);
		expect(detectPackageManager({}, "/app", has("pnpm-lock.yaml"))).toBe(
			"pnpm",
		);
		expect(detectPackageManager({}, "/app", has("yarn.lock"))).toBe("yarn");
		expect(detectPackageManager({}, "/app", has("bun.lockb"))).toBe("bun");
	});

	it("defaults to npm", () => {
		expect(detectPackageManager({}, "/app", none)).toBe("npm");
	});

	it("builds the matching install command", () => {
		expect(missingVoipMessage(["baileys-voip"], "yarn")).toContain(
			"`yarn add baileys-voip`",
		);
		expect(
			missingVoipMessage(["baileys-voip", "node-datachannel"], "npm"),
		).toContain("`npm i baileys-voip node-datachannel`");
	});
});
