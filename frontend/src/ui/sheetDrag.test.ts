import {describe, expect, it} from 'vitest'
import {releaseCloses} from './sheetDrag'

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
