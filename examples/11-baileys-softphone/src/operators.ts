import { existsSync, readFileSync } from "node:fs";

/** Someone who takes calls, on a WhatsApp number of their own. */
export interface Operator {
	name: string;
	/** The NestWhats client that holds their number. */
	client: string;
	token: string;
}

export const OPERATORS = Symbol("OPERATORS");

function isOperator(value: unknown): value is Operator {
	if (!value || typeof value !== "object") return false;
	const { name, client, token } = value as Record<string, unknown>;
	return (
		typeof name === "string" &&
		typeof client === "string" &&
		typeof token === "string"
	);
}

/**
 * The call centre's operators, from `operators.json`; without it, a single
 * operator whose token is `SOFTPHONE_TOKEN`. A real deployment checks people
 * against its own sign-in instead of a file of tokens.
 */
export function loadOperators(file = "operators.json"): Operator[] {
	if (!existsSync(file)) {
		return [
			{
				name: "Operator",
				client: "line-1",
				token: process.env.SOFTPHONE_TOKEN ?? "change-me",
			},
		];
	}
	const operators: unknown = JSON.parse(readFileSync(file, "utf8"));
	if (!Array.isArray(operators) || !operators.every(isOperator)) {
		throw new Error(`${file} must be a list of { name, client, token }`);
	}
	return operators;
}
