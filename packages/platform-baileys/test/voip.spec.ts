import { EventEmitter } from "node:events";
import { Logger } from "@nestjs/common";
import type { WASocket } from "baileys";
import { describe, expect, it, vi } from "vitest";
import {
	type BaileysCallEndedElsewhere,
	type BaileysMissedCall,
	VoipBridge,
} from "../src/voip.js";

class FakeManager extends EventEmitter {
	public destroyed = false;
	public constructor(public readonly sock: unknown) {
		super();
	}
	public async destroy(): Promise<void> {
		this.destroyed = true;
	}
}

function bridge(load?: () => Promise<never>) {
	const managers: FakeManager[] = [];
	const missed: BaileysMissedCall[] = [];
	const elsewhere: BaileysCallEndedElsewhere[] = [];
	const errors: unknown[] = [];
	const logger = new Logger("test");
	vi.spyOn(logger, "error").mockImplementation(() => {});
	const voip = new VoipBridge(
		{},
		{
			incomingCall: () => {},
			missedCall: (call) => missed.push(call),
			callEndedElsewhere: (call) => elsewhere.push(call),
			groupCallNotice: () => {},
			voipError: (error) => errors.push(error),
		},
		logger,
		"",
		load ??
			(async () =>
				({
					createCallManager: (sock: unknown) => {
						const manager = new FakeManager(sock);
						managers.push(manager);
						return manager;
					},
				}) as never),
	);
	return { voip, managers, missed, elsewhere, errors };
}

const sock = (name: string) => ({ name }) as unknown as WASocket;

describe("VoipBridge", () => {
	it("has no manager before a socket", async () => {
		const { voip } = bridge();
		await expect(voip.current()).rejects.toThrow(/initialize\(\) first/);
	});

	it("re-emits the manager's events with canonical ids and milliseconds", async () => {
		const { voip, managers, missed, elsewhere, errors } = bridge();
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
	});

	it("destroys the old manager and starts one on the new socket", async () => {
		const { voip, managers } = bridge();
		voip.attach(sock("a"));
		await voip.current();
		await voip.detach();
		voip.attach(sock("b"));
		const current = await voip.current();

		expect(managers[0].destroyed).toBe(true);
		expect(current).toBe(managers[1]);
		expect((managers[1].sock as { name: string }).name).toBe("b");
	});

	it("says what to install when baileys-voip is missing", async () => {
		const { voip } = bridge(async () => {
			throw new Error("Cannot find package 'baileys-voip'");
		});
		voip.attach(sock("a"));
		await expect(voip.current()).rejects.toThrow(/npm i baileys-voip/);
		await expect(voip.detach()).resolves.toBeUndefined();
	});
});
