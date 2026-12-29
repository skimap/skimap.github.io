import {describe, expect, it} from 'vitest'
import {dragBegins, dragFrom, inField, landing, speedometer, stretch} from './sheetDrag'

describe('dragBegins', () => {
    it('leaves a tap with a rolling finger to the browser: an iPhone drops the tap once a move is cancelled', () => {
        for (const dy of [0, 1, -3, 7, -7]) expect(dragBegins(dy), String(dy)).toBe(false);
    });
    it('takes a pull before the phone starts to scroll by itself, at about 10 px', () => {
        for (const dy of [8, -8, 40]) expect(dragBegins(dy), String(dy)).toBe(true);
    });
});

describe('dragFrom', () => {
    it('loses no more than the few px of a tap, however late the first move comes', () => {
        expect(dragFrom(100, 109)).toBe(108);
        expect(dragFrom(100, 180)).toBe(108);
        expect(dragFrom(100, 20)).toBe(92);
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

describe('landing', () => {
    const route = [0, 130, 406, 690]; // closed, small, medium, large
    it('goes to the nearest size when the finger stopped first', () => {
        expect(landing(route, 420, 0)).toBe(2);
        expect(landing(route, 560, 0)).toBe(3);
        expect(landing(route, 250, 0)).toBe(1);
        expect(landing(route, 60, 0)).toBe(0);
    });
    it('is thrown on by the speed of the finger', () => {
        expect(landing(route, 500, 300)).toBe(2);
        expect(landing(route, 500, -300)).toBe(3);
        expect(landing(route, 690, 2000)).toBe(2);
        expect(landing(route, 690, 4000)).toBe(0);
    });
    it('goes one size on with a flick, however short', () => {
        expect(landing(route, 400, 400)).toBe(1);
        expect(landing(route, 412, -400)).toBe(3);
        expect(landing([0, 487], 470, 400)).toBe(0);
    });
    it('closes the smallest size with a pull of two fifths of it, without speed', () => {
        expect(landing([0, 400], 230, 0)).toBe(0);
        expect(landing([0, 400], 250, 0)).toBe(1);
    });
    it('goes back to the size it was pulled from when the flick points there', () => {
        expect(landing(route, 500, 400)).toBe(2);
    });
    it('stays at the largest when it is flicked past it', () => {
        expect(landing(route, 700, -900)).toBe(3);
    });
});

describe('stretch', () => {
    it('gives less the further it is pulled, and has an end', () => {
        expect(stretch(0)).toBe(0);
        expect(stretch(10)).toBeCloseTo(3.8, 1);
        expect(stretch(100) - stretch(90)).toBeLessThan(stretch(10));
        expect(stretch(10000)).toBeLessThan(90);
    });
});

describe('speedometer', () => {
    it('reads the last moves', () => {
        const s = speedometer();
        for (let i = 0; i <= 10; i++) s.add(i * 10, i * 16);
        expect(s.at(165)).toBeCloseTo(625, 0);
    });
    it('reads a busy phone too, whose moves come far apart', () => {
        const s = speedometer();
        for (let i = 0; i <= 5; i++) s.add(i * 40, i * 100);
        expect(s.at(550)).toBeCloseTo(400, 0);
        expect(s.at(700)).toBe(0);
    });
    it('forgets the speed of a finger that rested before it let go', () => {
        const s = speedometer();
        for (let i = 0; i <= 10; i++) s.add(i * 10, i * 16);
        expect(s.at(400)).toBe(0);
        expect(speedometer().at(0)).toBe(0);
    });
});
