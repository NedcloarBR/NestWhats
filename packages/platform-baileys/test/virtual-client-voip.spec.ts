import { Logger } from "@nestjs/common";
import { ClientsRegistryService, NestWhatsClient } from "nestwhats";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BaileysAdapterFactory } from "../src/factory.js";
import type { BridgeTransport } from "../src/voip/bridge/transport.js";
import { VoipBridgeService } from "../src/voip/bridge/voip-bridge.service.js";
import { CallBudget } from "../src/voip/call-budget.js";

// node-datachannel is not installed here: report every call package present.
vi.mock("../src/voip/dependencies.js", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/voip/dependencies.js")>()),
	resolveModule: () => true,
}));

/** Registers a client the way the client manager registers a virtual one. */
function addVirtual(
	registry: ClientsRegistryService,
	factory: BaileysAdapterFactory,
	name: string,
	options?: Parameters<BaileysAdapterFactory["create"]>[1],
) {
	const adapter = factory.create(name, options);
	registry.add({
		name,
		adapter,
		client: new NestWhatsClient(name, adapter, {
			platform: factory.platform,
			adapterId: factory.id,
		}),
		platform: factory.platform,
		prefix: "!",
		virtual: true,
	});
	return adapter;
}

describe("calls on a virtual client", () => {
	let registry: ClientsRegistryService;
	let factory: BaileysAdapterFactory;

	beforeEach(() => {
		vi.spyOn(Logger.prototype, "log").mockImplementation(() => {});
		vi.spyOn(Logger.prototype, "debug").mockImplementation(() => {});
		registry = new ClientsRegistryService();
		factory = new BaileysAdapterFactory({
			authDir: ".baileys_auth_test",
			voip: { mode: "full", maxConcurrentCalls: 1, budget: new CallBudget(4) },
		});
	});

	afterEach(() => vi.restoreAllMocks());

	it("takes the factory's call settings", () => {
		const adapter = addVirtual(registry, factory, "virtual-1");
		expect(adapter.voipStatus).toMatchObject({
			mode: "full",
			maxConcurrentCalls: 1,
		});
	});

	it("replaces them whole with its own", () => {
		const adapter = addVirtual(registry, factory, "virtual-2", {
			voip: { mode: "outgoing", maxConcurrentCalls: 2 },
		});
		expect(adapter.voipStatus).toMatchObject({
			mode: "outgoing",
			maxConcurrentCalls: 2,
		});
	});

	it("opens a bridge line by the virtual client's name", async () => {
		addVirtual(registry, factory, "virtual-3");
		const sent: string[] = [];
		const transport: BridgeTransport = {
			isOpen: () => true,
			sendText: (text) => sent.push(text),
			sendBinary: () => {},
		};
		const bridge = new VoipBridgeService(registry);
		const line = await bridge.open(transport, { client: "virtual-3" });
		expect(line.client).toBe("virtual-3");
		expect(JSON.parse(sent[0])).toMatchObject({
			type: "hello",
			client: "virtual-3",
		});
		await bridge.onApplicationShutdown();
	});
});
