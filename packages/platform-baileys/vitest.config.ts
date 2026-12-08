import { defineConfig, mergeConfig } from "vitest/config";
import shared from "../../vitest.shared.js";

export default mergeConfig(
	shared,
	defineConfig({
		test: { name: "platform-baileys", root: import.meta.dirname },
	}),
);
