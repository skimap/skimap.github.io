/** The pure list logic of the owner's "Get these first" list. */

export const moveUp = (list: string[], i: number): string[] => {
    if (i <= 0 || i >= list.length) return list;
    const out = list.slice();
    [out[i - 1], out[i]] = [out[i], out[i - 1]];
    return out;
};

export const removeAt = (list: string[], i: number): string[] => list.filter((_, j) => j !== i);

/** Appends an id; the same list back when it is already there. */
export const addArea = (list: string[], id: string): string[] => list.includes(id) ? list : [...list, id];

/** Saves `next`; gives `next` when it worked and `prev` (with failed) when it did not. Nothing changed means nothing saved. */
export async function commit(prev: string[], next: string[], save: (list: string[]) => Promise<boolean>): Promise<{list: string[]; failed: boolean}> {
    if (next === prev) return {list: prev, failed: false};
    return await save(next) ? {list: next, failed: false} : {list: prev, failed: true};
}
