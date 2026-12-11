import { DisconnectReason as BaileysDisconnectReason } from "@whiskeysockets/baileys";
import { DisconnectKind, isTerminalDisconnect } from "nestwhats";
import { describe, expect, it } from "vitest";
import { toDisconnectReason } from "../src/events/disconnect-reason.map.js";

const boom = (statusCode: number, message = "") =>
	Object.assign(new Error(message), { output: { statusCode } });

describe("toDisconnectReason", () => {
	it.each([
		[BaileysDisconnectReason.loggedOut, DisconnectKind.LoggedOut],
		[BaileysDisconnectReason.restartRequired, DisconnectKind.RestartRequired],
		[BaileysDisconnectReason.forbidden, DisconnectKind.Forbidden],
		[BaileysDisconnectReason.connectionLost, DisconnectKind.ConnectionLost],
		[BaileysDisconnectReason.connectionReplaced, DisconnectKind.Conflict],
		[BaileysDisconnectReason.unavailableService, DisconnectKind.Unknown],
	])("maps %i to %s", (code, kind) => {
		expect(toDisconnectReason(boom(code)).kind).toBe(kind);
	});

	it("retries a server error (500) instead of treating it as rejected credentials", () => {
		const reason = toDisconnectReason(boom(BaileysDisconnectReason.badSession));
		expect(reason).toMatchObject({ kind: DisconnectKind.Unknown, code: 500 });
		expect(isTerminalDisconnect(reason)).toBe(false);
	});

	it("keeps Baileys' wording, or the reason's name without one", () => {
		expect(
			toDisconnectReason(boom(401, "Stream Errored (conflict)")).message,
		).toBe("Stream Errored (conflict)");
		expect(toDisconnectReason(boom(440)).message).toBe("connectionReplaced");
	});
});
