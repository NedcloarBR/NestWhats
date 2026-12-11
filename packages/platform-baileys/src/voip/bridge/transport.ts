/**
 * Where a line's frames go: whatever carries them to the program. A
 * WebSocket is the usual one; {@link webSocketBridgeTransport} wraps one.
 */
export interface BridgeTransport {
	isOpen(): boolean;
	sendText(text: string): void;
	sendBinary(data: Uint8Array): void;
	/** Bytes queued and not yet sent, so a slow program loses media instead of gaining delay. */
	bufferedBytes?(): number;
}

/** The part of a `ws` WebSocket (or a compatible one) a line needs. */
export interface BridgeWebSocket {
	readonly readyState: number;
	readonly bufferedAmount: number;
	send(data: string | Uint8Array, options?: { binary?: boolean }): void;
	on(
		event: "message",
		listener: (data: Buffer, isBinary: boolean) => void,
	): unknown;
	on(event: "close", listener: () => void): unknown;
}

const OPEN = 1;

export function webSocketBridgeTransport(
	socket: BridgeWebSocket,
): BridgeTransport {
	return {
		isOpen: () => socket.readyState === OPEN,
		sendText: (text) => socket.send(text),
		sendBinary: (data) => socket.send(data, { binary: true }),
		bufferedBytes: () => socket.bufferedAmount,
	};
}
