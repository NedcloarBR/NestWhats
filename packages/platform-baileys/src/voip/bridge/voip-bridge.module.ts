import { type DynamicModule, Module } from "@nestjs/common";
import {
	VOIP_BRIDGE_OPTIONS,
	type VoipBridgeOptions,
	VoipBridgeService,
} from "./voip-bridge.service.js";

/** Provides {@link VoipBridgeService}. Import it next to `NestWhatsModule.forRoot`. */
@Module({
	providers: [VoipBridgeService],
	exports: [VoipBridgeService],
})
export class VoipBridgeModule {
	public static forRoot(options: VoipBridgeOptions = {}): DynamicModule {
		return {
			module: VoipBridgeModule,
			providers: [{ provide: VOIP_BRIDGE_OPTIONS, useValue: options }],
		};
	}
}
