/** How long a message stays, in ms: time to notice it and to read it, never under four seconds. */
export const toastMs = (text: string): number => Math.min(10_000, Math.max(4000, 2000 + 70 * text.length))
