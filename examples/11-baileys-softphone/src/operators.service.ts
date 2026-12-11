import { Inject, Injectable } from "@nestjs/common";
import { OPERATORS, type Operator } from "./operators.js";

@Injectable()
export class OperatorsService {
	private readonly byToken: ReadonlyMap<string, Operator>;
	private readonly byClient: ReadonlyMap<string, Operator>;

	public constructor(@Inject(OPERATORS) operators: Operator[]) {
		this.byToken = new Map(
			operators.map((operator) => [operator.token, operator]),
		);
		this.byClient = new Map(
			operators.map((operator) => [operator.client, operator]),
		);
	}

	public authenticate(token: string | undefined): Operator | undefined {
		return token ? this.byToken.get(token) : undefined;
	}

	/** Whose number a client is. */
	public ofClient(client: string): Operator | undefined {
		return this.byClient.get(client);
	}
}
