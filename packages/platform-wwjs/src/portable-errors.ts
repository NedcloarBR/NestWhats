import { NestWhatsTimeoutError } from "nestwhats";

/**
 * whatsapp-web.js drives a browser, so its timeouts are puppeteer's: a
 * `TimeoutError` while waiting for the page, or a `ProtocolError` when a call
 * into the page outlives `protocolTimeout`.
 */
export function toPortableError(err: unknown): unknown {
	if (!(err instanceof Error)) return err;
	const timedOut =
		err.name === "TimeoutError" ||
		(err.name === "ProtocolError" && /timed out/i.test(err.message));
	return timedOut
		? new NestWhatsTimeoutError(`[NestWhats] ${err.message}`, err)
		: err;
}

/**
 * The client, with every promise it returns rejecting with
 * `NestWhatsTimeoutError` instead of puppeteer's own when the page did not
 * answer in time. Wrapped methods are cached so they keep their identity.
 */
export function withPortableErrors<T extends object>(target: T): T {
	const wrapped = new Map<PropertyKey, unknown>();
	return new Proxy(target, {
		get(object, property) {
			const value = Reflect.get(object, property, object);
			if (typeof value !== "function") return value;
			let fn = wrapped.get(property);
			if (!fn) {
				fn = (...args: unknown[]) => {
					const result = (value as (...a: unknown[]) => unknown).apply(
						object,
						args,
					);
					return result instanceof Promise
						? result.catch((err: unknown) => {
								throw toPortableError(err);
							})
						: result;
				};
				wrapped.set(property, fn);
			}
			return fn;
		},
	});
}
