import { NestWhatsTimeoutError } from "nestwhats";

const TIMED_OUT = 408;

interface BoomLike {
	isBoom: true;
	message: string;
	output?: { statusCode?: number };
}

function isBoom(err: unknown): err is BoomLike {
	return (
		typeof err === "object" &&
		err !== null &&
		(err as { isBoom?: unknown }).isBoom === true
	);
}

/** Baileys' timeouts are a `Boom` with status 408; everything else passes through. */
export function toPortableError(err: unknown): unknown {
	if (isBoom(err) && err.output?.statusCode === TIMED_OUT) {
		return new NestWhatsTimeoutError(`[NestWhats] ${err.message}`, err);
	}
	return err;
}

/**
 * The socket, with every promise it returns rejecting with
 * `NestWhatsTimeoutError` instead of Baileys' `Boom` when WhatsApp did not
 * answer in time. Everything else — properties, `ev`, synchronous returns — is
 * the socket's own. Wrapped methods are cached, so a method handed out as a
 * callback (`updateMediaMessage`) stays the same function.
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
