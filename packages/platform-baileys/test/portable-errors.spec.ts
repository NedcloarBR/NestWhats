import { NestWhatsTimeoutError } from "nestwhats";
import { describe, expect, it } from "vitest";
import { withPortableErrors } from "../src/portable-errors.js";

const boom = (statusCode: number) =>
	Object.assign(new Error("Timed Out"), {
		isBoom: true,
		output: { statusCode },
	});

describe("withPortableErrors", () => {
	const socket = {
		query: async (): Promise<never> => {
			throw boom(408);
		},
		logout: async (): Promise<never> => {
			throw boom(401);
		},
		user: { id: "me" },
		sync: () => 42,
	};

	it("turns a 408 into NestWhatsTimeoutError, keeping the original", async () => {
		const error = await withPortableErrors(socket)
			.query()
			.catch((err: unknown) => err);
		expect(error).toBeInstanceOf(NestWhatsTimeoutError);
		expect((error as NestWhatsTimeoutError).cause).toMatchObject({
			isBoom: true,
		});
	});

	it("lets every other error through untouched", async () => {
		await expect(withPortableErrors(socket).logout()).rejects.toMatchObject({
			output: { statusCode: 401 },
		});
	});

	it("leaves properties and synchronous methods alone", () => {
		const wrapped = withPortableErrors(socket);
		expect(wrapped.user).toBe(socket.user);
		expect(wrapped.sync()).toBe(42);
	});

	it("hands out the same function every time", () => {
		const wrapped = withPortableErrors(socket);
		expect(wrapped.query).toBe(wrapped.query);
	});
});
