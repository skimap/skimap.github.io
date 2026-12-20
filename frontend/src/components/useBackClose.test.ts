import {describe, expect, it} from 'vitest'
import {createBackCloser, sheetPopRecently} from './useBackClose'

/** Just enough of window: a history stack with pushState / replaceState / back and popstate. */
function fakeWindow() {
    const entries: { state: unknown; url: string }[] = [{state: null, url: '#14/1/2'}];
    let at = 0;
    const listeners = new Set<() => void>();
    const win = {
        history: {
            get state() { return entries[at].state; },
            pushState(state: unknown, _t: string, url: string) { entries.splice(at + 1); entries.push({state, url}); at++; },
            replaceState(state: unknown, _t: string, url: string) { entries[at] = {state, url}; },
            back() { at--; [...listeners].forEach(l => l()); },
        },
        location: {get href() { return entries[at].url; }},
        addEventListener: (_: 'popstate', l: () => void) => { listeners.add(l); },
        removeEventListener: (_: 'popstate', l: () => void) => { listeners.delete(l); },
    };
    return {win, entries, depth: () => at, listeners};
}
const tick = () => Promise.resolve().then(() => {});

describe('createBackCloser', () => {
    it('reports no sheet pop before one happened', () => expect(sheetPopRecently('#14/1/2')).toBe(false));
    it('reports a sheet pop after back, for the hash sync to ignore', () => {
        const f = fakeWindow();
        createBackCloser(f.win)(() => {});
        f.win.history.back();
        expect(sheetPopRecently('#other')).toBe(false); // a different address is a pasted link
        expect(sheetPopRecently('#14/1/2')).toBe(true);
        expect(sheetPopRecently('#14/1/2')).toBe(false); // consumed
    });
    it('reports a sheet pop after a UI close, before its back() lands', async () => {
        const f = fakeWindow();
        createBackCloser(f.win)(() => {})();
        await tick();
        expect(sheetPopRecently('#14/1/2')).toBe(true);
    });
    it('pushes one entry with the same url when a sheet opens', () => {
        const f = fakeWindow();
        createBackCloser(f.win)(() => {});
        expect(f.depth()).toBe(1);
        expect(f.entries[1].url).toBe('#14/1/2');
    });
    it('closes the sheet on back', () => {
        const f = fakeWindow();
        let closed = 0;
        createBackCloser(f.win)(() => closed++);
        f.win.history.back();
        expect(closed).toBe(1);
        expect(f.depth()).toBe(0);
    });
    it('does not pop again when the cleanup follows a back press', async () => {
        const f = fakeWindow();
        const detach = createBackCloser(f.win)(() => {});
        f.win.history.back();
        detach();
        await tick();
        expect(f.depth()).toBe(0);
    });
    it('pops its entry when closed from the UI', async () => {
        const f = fakeWindow();
        let closed = 0;
        const detach = createBackCloser(f.win)(() => closed++);
        detach();
        await tick();
        expect(f.depth()).toBe(0);
        expect(closed).toBe(0);
        expect(f.listeners.size).toBe(0);
    });
    it('does not pop when our entry is no longer on top', async () => {
        const f = fakeWindow();
        const detach = createBackCloser(f.win)(() => {});
        f.win.history.pushState(null, '', '#other');
        detach();
        await tick();
        expect(f.depth()).toBe(2);
    });
    it('survives a hash write that keeps the state', async () => {
        const f = fakeWindow();
        const detach = createBackCloser(f.win)(() => {});
        f.win.history.replaceState(f.win.history.state, '', '#15/3/4');
        detach();
        await tick();
        expect(f.depth()).toBe(0);
    });
    it('hands the entry to the next sheet in the same turn: one entry, no pop', async () => {
        const f = fakeWindow();
        const attach = createBackCloser(f.win);
        let second = 0;
        const first = attach(() => {});
        first();
        attach(() => second++);
        await tick();
        expect(f.depth()).toBe(1);
        f.win.history.back();
        expect(second).toBe(1);
    });
    it('a handler that re-attaches keeps one entry and a second back reaches it again', () => {
        const f = fakeWindow();
        const attach = createBackCloser(f.win);
        let calls = 0;
        const handler = () => {
            calls++;
            if (calls === 1) attach(handler); // what the hook does for 'stay'
        };
        attach(handler);
        expect(f.depth()).toBe(1);
        f.win.history.back();
        expect(calls).toBe(1);
        expect(f.depth()).toBe(1); // a new entry was pushed
        f.win.history.back();
        expect(calls).toBe(2);
        expect(f.depth()).toBe(0);
    });
    it('a panel that hands its entry over while another sits on top gets a fresh one when it is on top again', async () => {
        const f = fakeWindow();
        const attach = createBackCloser(f.win);
        let a = 0, b = 0;
        // A (the route panel) opens; B (friends) opens beside it: A's entry is released in the same commit, B takes over.
        const detachA = attach(() => a++);
        detachA();
        const detachB = attach(() => b++);
        await tick();
        expect(f.depth()).toBe(1);
        // B closes (X, Esc or Back would end up here) and A is on top again in the same commit: it attaches anew.
        detachB();
        attach(() => a++);
        await tick();
        expect(f.depth()).toBe(1); // one entry, owned by A
        f.win.history.back();
        expect(a).toBe(1); // the next Back reaches A (minimises the route) instead of leaving the site
        expect(b).toBe(0);
    });
});
