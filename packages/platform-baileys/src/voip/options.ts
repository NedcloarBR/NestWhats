import type { CallManagerOptions } from "baileys-voip";
import type { CallBudget } from "./call-budget.js";

/**
 * - `full`: answers and places calls. The call engine runs for as long as the
 *   client is connected, because an offer can only be answered by an engine
 *   that saw it arrive.
 * - `outgoing`: places calls only. The engine starts with the first call and
 *   stops once calls have been over for `idleShutdownMs`; offers ring on the
 *   account's other devices.
 * - `off`: no calls.
 */
export type BaileysVoipMode = "off" | "outgoing" | "full";

export interface BaileysVoipOptions extends CallManagerOptions {
	/** Defaults to `full`. */
	mode?: BaileysVoipMode;
	/** Calls this client holds at once, placed and answered together. Defaults to 1. */
	maxConcurrentCalls?: number;
	/** A limit shared with other clients; see {@link CallBudget}. */
	budget?: CallBudget;
	/** Hangs a call up after this long. No limit by default. */
	maxCallDurationMs?: number;
	/**
	 * Allows placing and answering with video. Off by default: sending video
	 * encodes it in this process, the most expensive thing a call does.
	 */
	video?: boolean;
	/** In `outgoing` mode, how long the engine outlives the last call. Defaults to 30s. */
	idleShutdownMs?: number;
}

/** What the `voip` option takes: `true` is `full` with the defaults. */
export type BaileysVoipSetting = boolean | BaileysVoipMode | BaileysVoipOptions;

export interface ResolvedVoipOptions {
	mode: Exclude<BaileysVoipMode, "off">;
	maxConcurrentCalls: number;
	budget?: CallBudget;
	maxCallDurationMs?: number;
	video: boolean;
	idleShutdownMs: number;
	manager: CallManagerOptions;
}

const DEFAULT_IDLE_SHUTDOWN_MS = 30_000;

function toObject(setting: BaileysVoipSetting): BaileysVoipOptions {
	if (typeof setting === "object") return setting;
	if (typeof setting === "string") return { mode: setting };
	return {};
}

/**
 * What `enableVoip` turns on: a mode, or `true`, keeps the limits the client
 * was configured with and changes only the mode; an object replaces them.
 */
export function withConfiguredLimits(
	configured: BaileysVoipSetting | undefined,
	setting: BaileysVoipSetting,
): BaileysVoipSetting {
	if (typeof setting === "object" || setting === false) return setting;
	const base = configured === undefined ? {} : toObject(configured);
	if (setting !== true) return { ...base, mode: setting };
	const mode = base.mode && base.mode !== "off" ? base.mode : "full";
	return { ...base, mode };
}

/** The setting with its defaults, or `undefined` when it turns calls off. */
export function resolveVoipOptions(
	setting?: BaileysVoipSetting,
): ResolvedVoipOptions | undefined {
	if (setting === undefined || setting === false) return undefined;
	const {
		mode = "full",
		maxConcurrentCalls = 1,
		budget,
		maxCallDurationMs,
		video = false,
		idleShutdownMs = DEFAULT_IDLE_SHUTDOWN_MS,
		...manager
	} = toObject(setting);
	if (mode === "off") return undefined;
	if (!Number.isInteger(maxConcurrentCalls) || maxConcurrentCalls < 1) {
		throw new RangeError(
			`[NestWhats] voip.maxConcurrentCalls needs a whole number of calls, got ${maxConcurrentCalls}`,
		);
	}
	return {
		mode,
		maxConcurrentCalls,
		budget,
		maxCallDurationMs,
		video,
		idleShutdownMs,
		manager,
	};
}
