import { EventEmitter } from "node:events";
import {
	Inject,
	Injectable,
	type OnApplicationShutdown,
	Optional,
} from "@nestjs/common";
import { ClientsRegistryService } from "nestwhats";
import { BaileysAdapter } from "../../adapter.js";
import { loadMediaFactory, type MediaFactory } from "./call-session.js";
import type { BridgeCallInfo } from "./protocol.js";
import {
	type BridgeTransport,
	type BridgeWebSocket,
	webSocketBridgeTransport,
} from "./transport.js";
import {
	VoipLine,
	type VoipLineEndedCall,
	type VoipLineOptions,
} from "./voip-line.js";

export const VOIP_BRIDGE_OPTIONS = Symbol.for("NESTWHATS::VOIP_BRIDGE_OPTIONS");

export type VoipBridgeOptions = Pick<VoipLineOptions, "maxBufferedBytes">;

export interface OpenVoipLineOptions extends VoipLineOptions {
	/** The client whose calls the line carries. Defaults to the default client. */
	client?: string;
}

/** What happens on every line, each with the line it happened on; `line.client` names the client. */
export interface VoipBridgeEvents {
	lineOpened: [line: VoipLine];
	lineClosed: [line: VoipLine];
	callStarted: [call: BridgeCallInfo, line: VoipLine];
	callEnded: [call: VoipLineEndedCall, line: VoipLine];
}

/**
 * Opens call lines: the application authenticates the program, decides
 * which client it may drive, and hands its socket here. Nothing about who may
 * connect, or where, is decided by this service.
 */
@Injectable()
export class VoipBridgeService
	extends EventEmitter<VoipBridgeEvents>
	implements OnApplicationShutdown
{
	private media?: Promise<MediaFactory>;
	private readonly lines = new Set<VoipLine>();

	public constructor(
		private readonly registry: ClientsRegistryService,
		@Optional()
		@Inject(VOIP_BRIDGE_OPTIONS)
		private readonly defaults: VoipBridgeOptions = {},
	) {
		super();
	}

	/** The lines open now, of every client. */
	public get openLines(): readonly VoipLine[] {
		return [...this.lines];
	}

	/** Opens a line over any transport; feed it the program's frames with `line.receive()`. */
	public async open(
		transport: BridgeTransport,
		options: OpenVoipLineOptions = {},
	): Promise<VoipLine> {
		const adapter = this.registry.get(options.client);
		if (!(adapter instanceof BaileysAdapter)) {
			throw new Error(`No Baileys client named ${options.client ?? "default"}`);
		}
		this.media ??= loadMediaFactory();
		const name =
			this.registry.getEntry(options.client)?.name ??
			options.client ??
			"default";
		const line = new VoipLine(transport, name, adapter, await this.media, {
			...this.defaults,
			...options,
		});
		this.lines.add(line);
		line.on("callStarted", (call) => this.emit("callStarted", call, line));
		line.on("callEnded", (call) => this.emit("callEnded", call, line));
		line.once("close", () => {
			this.lines.delete(line);
			this.emit("lineClosed", line);
		});
		this.emit("lineOpened", line);
		return line;
	}

	/** Opens a line on a `ws` WebSocket: its messages reach the line, and closing it closes the line. */
	public async attach(
		socket: BridgeWebSocket,
		options: OpenVoipLineOptions = {},
	): Promise<VoipLine> {
		const line = await this.open(webSocketBridgeTransport(socket), options);
		socket.on("message", (data, isBinary) =>
			line.receive(isBinary ? data : data.toString()),
		);
		socket.on("close", () => void line.close());
		return line;
	}

	public async onApplicationShutdown(): Promise<void> {
		await Promise.all([...this.lines].map((line) => line.close()));
	}
}
