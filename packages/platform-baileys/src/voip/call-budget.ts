/**
 * A number of calls shared between clients.
 *
 * Calls cost CPU on the process's main thread, so the limit that matters is
 * often the process's, not one client's. Give the same budget to every
 * client — on the factory, it is shared by all of them — and a call is placed
 * or answered only while both its client's limit and the budget have room.
 *
 * ```typescript
 * new BaileysAdapterFactory({ voip: { budget: new CallBudget(4) } })
 * ```
 */
export class CallBudget {
	private used = 0;

	public constructor(public readonly max: number) {
		if (!Number.isInteger(max) || max < 1) {
			throw new RangeError(
				`[NestWhats] A call budget needs a whole number of calls, got ${max}`,
			);
		}
	}

	/** Calls holding a place right now. */
	public get inUse(): number {
		return this.used;
	}

	public get hasRoom(): boolean {
		return this.used < this.max;
	}

	/** Takes a place, or answers false when there is none. */
	public tryAcquire(): boolean {
		if (!this.hasRoom) return false;
		this.used++;
		return true;
	}

	public release(): void {
		if (this.used > 0) this.used--;
	}
}
