import type {Detent} from './sheetDrag'

export interface SheetMemory { detent: Detent; scroll: number }

const DEFAULT: SheetMemory = {detent: 'medium', scroll: 0};
const memory = new Map<string, SheetMemory>();

/** What a sheet looked like when it was last left, for the rest of the session (module memory, not storage). */
export function recall(key: string | undefined): SheetMemory {
    return (key !== undefined && memory.get(key)) || {...DEFAULT};
}

export function remember(key: string | undefined, patch: Partial<SheetMemory>): void {
    if (key === undefined) return;
    memory.set(key, {...recall(key), ...patch});
}

export function forgetAll(): void {
    memory.clear();
}
