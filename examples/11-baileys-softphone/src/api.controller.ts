import {
	Controller,
	Get,
	Headers,
	UnauthorizedException,
} from "@nestjs/common";
import { ClientsRegistryService } from "nestwhats";
import { CallHistoryService } from "./call-history.service.js";
import type { Operator } from "./operators.js";
import { OperatorsService } from "./operators.service.js";

/** What the softphone page reads, with the operator's token as a bearer token. */
@Controller("api")
export class ApiController {
	public constructor(
		private readonly operators: OperatorsService,
		private readonly registry: ClientsRegistryService,
		private readonly history: CallHistoryService,
	) {}

	/** Who the token belongs to, and the state of their line. */
	@Get("me")
	public me(@Headers("authorization") authorization?: string) {
		const operator = this.operator(authorization);
		const line = this.registry.getEntry(operator.client);
		return {
			name: operator.name,
			line: operator.client,
			status: line?.status ?? "unknown",
			phone: line?.info?.phone,
		};
	}

	@Get("calls")
	public calls(@Headers("authorization") authorization?: string) {
		return this.history.forOperator(this.operator(authorization).name);
	}

	private operator(authorization: string | undefined): Operator {
		const token = authorization?.replace(/^Bearer\s+/i, "");
		const operator = this.operators.authenticate(token);
		if (!operator) throw new UnauthorizedException();
		return operator;
	}
}
