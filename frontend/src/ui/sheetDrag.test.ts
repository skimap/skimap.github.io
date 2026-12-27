import {describe, expect, it} from 'vitest'
import {detentAfterDrag, dragBegins, inField, releaseCloses} from './sheetDrag'

describe('dragBegins', () => {
    it('leaves a tap with a rolling finger to the browser: an iPhone drops the tap once a move is cancelled', () => {
        for (const dy of [0, 1, -3, 7, -7]) expect(dragBegins(dy), String(dy)).toBe(false);
    });
    it('takes a pull before the phone starts to scroll by itself, at about 10 px', () => {
        for (const dy of [8, -8, 40]) expect(dragBegins(dy), String(dy)).toBe(true);
    });
});

describe('inField', () => {
    const at = (inside: boolean) => ({closest: (s: string) => inside && s.includes('input') ? {} : null}) as unknown as EventTarget;
    it('knows a touch in a field, where moving the finger moves the cursor', () => {
        expect(inField(at(true))).toBe(true);
        expect(inField(at(false))).toBe(false);
        expect(inField(null)).toBe(false);
    });
});

describe('releaseCloses', () => {
    it('closes after a long pull', () => {
        expect(releaseCloses(120, 400, 0.1)).toBe(true);
    });
    it('closes after a quick flick, even a short one', () => {
        expect(releaseCloses(30, 400, 0.8)).toBe(true);
    });
    it('snaps back after a small slow pull', () => {
        expect(releaseCloses(40, 400, 0.1)).toBe(false);
    });
    it('needs a longer pull on a taller sheet, up to a limit', () => {
        expect(releaseCloses(90, 400, 0)).toBe(false);
        expect(releaseCloses(130, 1000, 0)).toBe(true);
    });
    it('never closes on an upward move', () => {
        expect(releaseCloses(-50, 400, -2)).toBe(false);
        expect(releaseCloses(0, 400, 3)).toBe(false);
    });
});

describe('detentAfterDrag', () => {
    it('goes large on an upward drag or flick from medium', () => {
        expect(detentAfterDrag('medium', -200, 400, 0)).toBe('large');
        expect(detentAfterDrag('medium', -20, 400, -0.8)).toBe('large');
    });
    it('goes to medium, never straight to close, from large', () => {
        expect(detentAfterDrag('large', 100, 700, 0)).toBe('medium');
        expect(detentAfterDrag('large', 600, 700, 2)).toBe('medium');
    });
    it('closes from medium on a downward release', () => {
        expect(detentAfterDrag('medium', 300, 400, 0)).toBe('close');
    });
    it('stays on a small drag', () => {
        expect(detentAfterDrag('medium', 10, 400, 0)).toBe('medium');
        expect(detentAfterDrag('large', -50, 700, 0)).toBe('large');
    });
    it('steps down to small where the sheet has that size, and closes only from there', () => {
        expect(detentAfterDrag('medium', 300, 400, 0, true)).toBe('small');
        expect(detentAfterDrag('medium', 10, 400, 0, true)).toBe('medium');
        expect(detentAfterDrag('large', 600, 700, 2, true)).toBe('medium');
        expect(detentAfterDrag('small', 40, 90, 0, true)).toBe('close');
    });
    it('comes up from small, a short way or a long one', () => {
        expect(detentAfterDrag('small', -30, 90, 0, true)).toBe('medium');
        expect(detentAfterDrag('small', -400, 90, -2, true)).toBe('medium');
        expect(detentAfterDrag('small', -5, 90, 0, true)).toBe('small');
    });
});
