// What the person has open that a reload would throw away: an open sheet, a kept route, days being sent.
// A silent update waits while anything is held here.
const reasons = new Set<string>();

export function holdPage(reason: string, on: boolean): void {
    if (on) reasons.add(reason); else reasons.delete(reason);
}

export const hasOpenWork = (): boolean => reasons.size > 0;
export const holdsPage = (reason: string): boolean => reasons.has(reason);
