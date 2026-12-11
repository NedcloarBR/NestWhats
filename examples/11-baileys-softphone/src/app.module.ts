import { Module } from "@nestjs/common";
import {
	BaileysAdapterFactory,
	VoipBridgeModule,
} from "@nestwhats/platform-baileys";
import { NestWhatsClientConfig, NestWhatsModule } from "nestwhats";
import { ApiController } from "./api.controller.js";
import { CallHistoryService } from "./call-history.service.js";
import { loadOperators, OPERATORS } from "./operators.js";
import { OperatorsService } from "./operators.service.js";
import { PhoneGateway } from "./phone.gateway.js";

const operators = loadOperators();
const lines = [...new Set(operators.map((operator) => operator.client))];

@Module({
	imports: [
		NestWhatsModule.forRoot({
			adapters: [
				new BaileysAdapterFactory({
					authDir: ".baileys_auth",
					markOnlineOnConnect: false,
					// `full` so offers reach the operators; one call per number.
					voip: { mode: "full", video: true, maxConcurrentCalls: 1 },
				}),
			],
			// One client per number: each operator links their own.
			clients: lines.map(
				(name) => new NestWhatsClientConfig(BaileysAdapterFactory, { name }),
			),
			reconnect: {},
		}),
		VoipBridgeModule,
	],
	controllers: [ApiController],
	providers: [
		{ provide: OPERATORS, useValue: operators },
		OperatorsService,
		CallHistoryService,
		PhoneGateway,
	],
})
export class AppModule {}
