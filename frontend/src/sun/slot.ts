// The day and time chosen in Sun mode, outside React's state: a drag changes it on every frame, and only what shows
// the time should follow, not the whole map screen.
import {useSyncExternalStore} from 'react'
import type {Slot} from './clock'

export interface SlotStore {
    get(): Slot;
    set(slot: Slot): void;
    /** Calls back after every change; the answer ends it. */
    subscribe(onChange: () => void): () => void;
}

export function createSlotStore(first: Slot): SlotStore {
    let slot = first;
    const heard = new Set<() => void>();
    return {
        get: () => slot,
        set: next => {
            if (next.ymd === slot.ymd && next.minutes === slot.minutes) return;
            slot = next;
            for (const f of [...heard]) f();
        },
        subscribe: onChange => { heard.add(onChange); return () => { heard.delete(onChange); }; },
    };
}

/** What `pick` reads from the slot. Renders again only when that value changes, so it must be a plain value. */
export function useSlot<T extends string | number>(store: SlotStore, pick: (slot: Slot) => T): T {
    const read = () => pick(store.get());
    return useSyncExternalStore(store.subscribe, read, read);
}
