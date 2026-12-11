import { Injectable, type OnModuleInit } from "@nestjs/common";
import { VoipBridgeService } from "@nestwhats/platform-baileys";
import { OperatorsService } from "./operators.service.js";

export interface CallRecord {
	callId: string;
	operator: string;
	direction: "incoming" | "outgoing";
	peer: string;
	startedAt: number;
	endedAt?: number;
	endedBy?: string;
}

/**
 * Every call the operators' lines carried. WhatsApp does not add calls taken
 * on a linked device to the phone's call history, so the backend keeps its
 * own; a real one would write to a database or a CRM here.
 */
@Injectable()
export class CallHistoryService implements OnModuleInit {
	private readonly records: CallRecord[] = [];

	public constructor(
		private readonly calls: VoipBridgeService,
		private readonly operators: OperatorsService,
	) {}

	public onModuleInit(): void {
		this.calls.on("callStarted", (call, line) => {
			this.records.unshift({
				callId: call.callId,
				operator: this.operators.ofClient(line.client)?.name ?? line.client,
				direction: call.direction,
				peer: call.peer,
				startedAt: Date.now(),
			});
			this.records.length = Math.min(this.records.length, 1000);
		});
		this.calls.on("callEnded", (call) => {
			const record = this.records.find((r) => r.callId === call.callId);
			if (!record) return;
			record.endedAt = Date.now();
			record.endedBy = call.reason?.by;
		});
	}

	public forOperator(name: string, limit = 20): CallRecord[] {
		return this.records.filter((r) => r.operator === name).slice(0, limit);
	}
}
