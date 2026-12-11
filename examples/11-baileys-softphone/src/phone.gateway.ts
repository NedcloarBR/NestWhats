import type { IncomingMessage } from "node:http";
import { Logger } from "@nestjs/common";
import { type OnGatewayConnection, WebSocketGateway } from "@nestjs/websockets";
import { VoipBridgeService } from "@nestwhats/platform-baileys";
import type { WebSocket } from "ws";
import { OperatorsService } from "./operators.service.js";

/**
 * The softphone's line: authenticates the operator, then hands the socket to
 * NestWhats bound to their own number. Everything after that is the VoIP
 * bridge's protocol.
 */
@WebSocketGateway({ path: "/api/phone" })
export class PhoneGateway implements OnGatewayConnection {
	private readonly logger = new Logger(PhoneGateway.name);

	public constructor(
		private readonly operators: OperatorsService,
		private readonly calls: VoipBridgeService,
	) {}

	public async handleConnection(socket: WebSocket, request: IncomingMessage) {
		// Browsers cannot set headers on a WebSocket, so the token comes in the query.
		const url = new URL(request.url ?? "/", "http://localhost");
		const operator = this.operators.authenticate(
			url.searchParams.get("token") ?? undefined,
		);
		if (!operator) {
			socket.close(4001, "Unauthorized");
			return;
		}
		try {
			await this.calls.attach(socket, { client: operator.client });
			this.logger.log(`${operator.name} is on ${operator.client}`);
		} catch (err: unknown) {
			socket.close(4004, err instanceof Error ? err.message : "No line");
		}
	}
}
