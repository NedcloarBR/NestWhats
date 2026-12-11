import { EventEmitter, once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { Logger } from "@nestjs/common";
import type { ClientsRegistryService } from "nestwhats";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { BaileysAdapter } from "../src/adapter.js";
import { LiveStream } from "../src/voip/bridge/live-stream.js";
import {
	type BridgeEvent,
	BridgeMediaKind,
	decodeBridgeFrame,
	encodeBridgeFrame,
	parseBridgeCommand,
} from "../src/voip/bridge/protocol.js";
import { VoipBridgeService } from "../src/voip/bridge/voip-bridge.service.js";

describe("protocol", () => {
	it("round-trips a media frame", () => {
		const payload = Buffer.from([1, 2, 3, 4]);
		const frame = decodeBridgeFrame(
			encodeBridgeFrame({
				kind: BridgeMediaKind.Video,
				stream: 513,
				keyframe: true,
				orientation: 270,
				timestamp: 0xfffffffe,
				payload,
			}),
		);
		expect(frame).toMatchObject({
			kind: BridgeMediaKind.Video,
			stream: 513,
			keyframe: true,
			orientation: 270,
			timestamp: 0xfffffffe,
		});
		expect(Buffer.from(frame?.payload ?? [])).toEqual(payload);
	});

	it("ignores short frames and unknown kinds", () => {
		expect(decodeBridgeFrame(Buffer.alloc(4))).toBeUndefined();
		expect(
			decodeBridgeFrame(Buffer.from([9, 0, 0, 1, 0, 0, 0, 0])),
		).toBeUndefined();
	});

	it("accepts known commands only", () => {
		expect(parseBridgeCommand('{"type":"hangup","callId":"x"}')).toEqual({
			type: "hangup",
			callId: "x",
		});
		expect(parseBridgeCommand('{"type":"format-disk"}')).toBeUndefined();
		expect(parseBridgeCommand("not json")).toBeUndefined();
	});
});

describe("LiveStream", () => {
	it("drops the oldest data once the queue is full", async () => {
		const stream = new LiveStream(4);
		stream.feed(Buffer.from([1, 2]));
		stream.feed(Buffer.from([3, 4]));
		stream.feed(Buffer.from([5, 6]));
		const chunks: Buffer[] = [];
		stream.on("data", (chunk: Buffer) => chunks.push(chunk));
		await new Promise((resolve) => setImmediate(resolve));
		expect(Buffer.concat(chunks)).toEqual(Buffer.from([3, 4, 5, 6]));
		stream.end();
	});
});

class FakeCall extends EventEmitter {
	public state = { status: "connecting" } as {
		status: string;
		endReason?: unknown;
	};
	public videoEnabled = false;
	public readonly audioOut = new PassThrough();
	public readonly receiver = {
		subscribe: () => this.audioOut,
		speaking: new EventEmitter(),
	};
	public readonly videoReceiver = new EventEmitter();
	public readonly subscribe = vi.fn();
	public readonly requestKeyframe = vi.fn();
	public readonly hangup = vi.fn(async () => this.end());

	public constructor(public readonly id: string) {
		super();
	}

	public setStatus(status: string): void {
		const from = this.state;
		this.state = { status };
		this.emit("stateChange", from, this.state);
	}

	public end(): void {
		const from = this.state;
		this.state = { status: "ended", endReason: { by: "us" } };
		this.emit("stateChange", from, this.state);
	}
}

function fakeAdapter() {
	const adapter = Object.create(BaileysAdapter.prototype) as BaileysAdapter &
		EventEmitter;
	EventEmitter.call(adapter);
	const calls: FakeCall[] = [];
	Object.assign(adapter, {
		getContact: vi.fn(async (id: string) =>
			id.startsWith("000") ? undefined : { id },
		),
		placeCall: vi.fn(async () => {
			const call = new FakeCall(`C${calls.length + 1}`);
			calls.push(call);
			return call;
		}),
	});
	return { adapter, calls };
}

class Program {
	public readonly events: BridgeEvent[] = [];
	public readonly media: Buffer[] = [];
	private waiters: Array<() => void> = [];

	public constructor(public readonly ws: WebSocket) {
		ws.on("message", (data: Buffer, binary: boolean) => {
			if (binary) this.media.push(data);
			else this.events.push(JSON.parse(data.toString()) as BridgeEvent);
			for (const wake of this.waiters.splice(0)) wake();
		});
	}

	public send(command: object): void {
		this.ws.send(JSON.stringify(command));
	}

	public async next<T extends BridgeEvent["type"]>(
		type: T,
	): Promise<Extract<BridgeEvent, { type: T }>> {
		for (;;) {
			const found = this.events.find((event) => event.type === type);
			if (found) {
				this.events.splice(this.events.indexOf(found), 1);
				return found as Extract<BridgeEvent, { type: T }>;
			}
			await new Promise<void>((resolve) => this.waiters.push(resolve));
		}
	}
}

describe("VoipBridgeService", () => {
	let server: Server;
	let wss: WebSocketServer;
	let service: VoipBridgeService;
	let url: string;
	let fake: ReturnType<typeof fakeAdapter>;
	let lineOptions: Parameters<VoipBridgeService["attach"]>[1];

	beforeEach(async () => {
		vi.spyOn(Logger.prototype, "log").mockImplementation(() => {});
		vi.spyOn(Logger.prototype, "debug").mockImplementation(() => {});
		fake = fakeAdapter();
		const registry = {
			get: () => fake.adapter,
			getEntry: () => ({ name: "main" }),
		} as unknown as ClientsRegistryService;
		service = new VoipBridgeService(registry);
		lineOptions = {};
		// The application's own server and authentication: the service only opens lines.
		server = createServer();
		wss = new WebSocketServer({ server });
		wss.on("connection", (socket, request) => {
			const token = new URL(request.url ?? "/", "http://test").searchParams.get(
				"token",
			);
			if (token !== "secret") return socket.close(4001, "Unauthorized");
			void service.attach(socket, lineOptions);
		});
		await new Promise<void>((resolve) =>
			server.listen(0, "127.0.0.1", resolve),
		);
		url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterEach(async () => {
		await service.onApplicationShutdown();
		for (const client of wss.clients) client.terminate();
		wss.close();
		await new Promise<void>((resolve) => server.close(() => resolve()));
		vi.restoreAllMocks();
	});

	async function connect(token = "secret"): Promise<Program> {
		const ws = new WebSocket(`${url}?token=${token}`);
		const program = new Program(ws);
		await once(ws, "open");
		return program;
	}

	it("leaves turning programs away to the application", async () => {
		const ws = new WebSocket(`${url}?token=nope`);
		const [code] = await once(ws, "close");
		expect(code).toBe(4001);
		expect(service.openLines).toHaveLength(0);
	});

	it("places a call and carries its state and audio", async () => {
		const program = await connect();
		const hello = await program.next("hello");
		expect(hello).toMatchObject({
			client: "main",
			audio: { sampleRate: 16000 },
		});

		program.send({ type: "call", ref: "r1", to: "5511999999999" });
		const placed = await program.next("call");
		expect(placed.ref).toBe("r1");
		expect(placed.call).toMatchObject({ callId: "C1", direction: "outgoing" });
		expect(fake.adapter.placeCall).toHaveBeenCalledWith("5511999999999@user", {
			video: false,
		});
		const call = fake.calls[0];
		expect(call.subscribe).toHaveBeenCalled();

		call.setStatus("active");
		expect(await program.next("state")).toMatchObject({
			callId: "C1",
			status: "active",
		});

		call.audioOut.write(Buffer.alloc(640, 1));
		await vi.waitFor(() => expect(program.media).toHaveLength(1));
		const frame = decodeBridgeFrame(program.media[0]);
		expect(frame).toMatchObject({
			kind: BridgeMediaKind.Audio,
			stream: placed.call.stream,
		});
		expect(frame?.payload).toHaveLength(640);
	});

	it("offers incoming calls and lets the program take one", async () => {
		const program = await connect();
		await program.next("hello");
		const answered = new FakeCall("IN1");
		const offer = {
			id: "IN1",
			caller: "123@lid",
			callerPhone: undefined,
			name: "Ana",
			isVideo: false,
			groupId: undefined,
			accept: vi.fn(async () => answered),
			reject: vi.fn(async () => undefined),
		};
		fake.adapter.emit("incomingCall", offer);
		expect(await program.next("incoming")).toMatchObject({
			callId: "IN1",
			from: "123@lid",
			name: "Ana",
		});

		program.send({ type: "accept", ref: "a", callId: "IN1" });
		expect((await program.next("call")).call).toMatchObject({
			callId: "IN1",
			direction: "incoming",
			peer: "123@lid",
		});
		expect(offer.accept).toHaveBeenCalledWith({ video: false });
	});

	it("reports commands it cannot carry out", async () => {
		const program = await connect();
		await program.next("hello");
		program.send({ type: "call", ref: "n", to: "+000 1234" });
		expect(await program.next("error")).toMatchObject({
			ref: "n",
			message: "+000 1234 is not on WhatsApp",
		});
		program.send({ type: "hangup", ref: "h", callId: "missing" });
		expect(await program.next("error")).toMatchObject({ ref: "h" });
	});

	it("runs only the commands the application allows", async () => {
		lineOptions = { canRun: (command) => command.type !== "call" };
		const program = await connect();
		await program.next("hello");
		program.send({ type: "call", ref: "c", to: "5511999999999" });
		expect(await program.next("error")).toMatchObject({
			ref: "c",
			message: "Not allowed: call",
		});
		expect(fake.adapter.placeCall).not.toHaveBeenCalled();
	});

	it("tells the application when a call starts and ends", async () => {
		const program = await connect();
		await program.next("hello");
		const [line] = service.openLines;
		const started = vi.fn();
		const ended = vi.fn();
		line.on("callStarted", started);
		line.on("callEnded", ended);
		program.send({ type: "call", to: "5511999999999" });
		await program.next("call");
		expect(started).toHaveBeenCalledWith(
			expect.objectContaining({ callId: "C1" }),
		);
		fake.calls[0].end();
		expect(ended).toHaveBeenCalledWith(
			expect.objectContaining({ callId: "C1", reason: { by: "us" } }),
		);
		expect(line.calls).toHaveLength(0);
	});

	it("reports every line's calls on the service", async () => {
		const events: string[] = [];
		service.on("lineOpened", (line) => events.push(`open ${line.client}`));
		service.on("callStarted", (call, line) =>
			events.push(`start ${call.callId} ${line.client}`),
		);
		service.on("callEnded", (call) => events.push(`end ${call.callId}`));
		service.on("lineClosed", (line) => events.push(`close ${line.client}`));
		const program = await connect();
		await program.next("hello");
		program.send({ type: "call", to: "5511999999999" });
		await program.next("call");
		fake.calls[0].end();
		program.ws.close();
		await vi.waitFor(() => expect(events).toContain("close main"));
		expect(events).toEqual([
			"open main",
			"start C1 main",
			"end C1",
			"close main",
		]);
	});

	it("hangs up the program's calls when it disconnects", async () => {
		const program = await connect();
		await program.next("hello");
		program.send({ type: "call", to: "5511999999999" });
		await program.next("call");
		program.ws.close();
		await vi.waitFor(() => expect(fake.calls[0].hangup).toHaveBeenCalled());
	});
});
