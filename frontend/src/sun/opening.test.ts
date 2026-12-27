import {describe, expect, it} from 'vitest'
import {localToDate} from './clock'
import {isEvening, nextSlot, openingSlot} from './opening'

const SAALBACH = {lat: 47.39, lon: 12.64, tz: 'Europe/Vienna'};
const LEVI = {lat: 67.8, lon: 24.8, tz: 'Europe/Helsinki'};
const ASPEN = {lat: 39.18, lon: -106.82, tz: 'America/Denver'};
const at = (p: {tz: string}, ymd: string, h: number, m = 0) => localToDate(p.tz, ymd, h * 60 + m);

describe('isEvening', () => {
    it('starts at sunset in midwinter', () => {
        expect(isEvening(at(SAALBACH, '2026-12-28', 16, 10), SAALBACH)).toBe(false);
        expect(isEvening(at(SAALBACH, '2026-12-28', 16, 30), SAALBACH)).toBe(true);
    });
    it('starts after 17:00 when the sun sets later', () => {
        expect(isEvening(at(SAALBACH, '2027-03-15', 17), SAALBACH)).toBe(false);
        expect(isEvening(at(SAALBACH, '2027-03-15', 17, 1), SAALBACH)).toBe(true);
    });
    it('is not the time before sunrise', () => {
        expect(isEvening(at(SAALBACH, '2026-12-28', 0, 30), SAALBACH)).toBe(false);
        expect(isEvening(at(SAALBACH, '2026-12-28', 7, 30), SAALBACH)).toBe(false);
    });
    it('goes by the hour alone where the sun does not rise', () => {
        expect(isEvening(at(LEVI, '2026-12-28', 14), LEVI)).toBe(false);
        expect(isEvening(at(LEVI, '2026-12-28', 17, 1), LEVI)).toBe(true);
    });
});

describe('openingSlot', () => {
    it('is the present minute during the day', () => {
        expect(openingSlot(at(SAALBACH, '2026-12-28', 12, 34), SAALBACH)).toEqual({ymd: '2026-12-28', minutes: 754});
    });
    it('is tomorrow at 10:00 in the evening, also over the year end', () => {
        expect(openingSlot(at(SAALBACH, '2026-12-28', 21), SAALBACH)).toEqual({ymd: '2026-12-29', minutes: 600});
        expect(openingSlot(at(SAALBACH, '2026-12-31', 21), SAALBACH)).toEqual({ymd: '2027-01-01', minutes: 600});
    });
    it('is the new day at 8:00 after midnight', () => {
        expect(openingSlot(at(SAALBACH, '2026-12-29', 0, 30), SAALBACH)).toEqual({ymd: '2026-12-29', minutes: 480});
    });
    it('goes by the clock of the resort, not of the device', () => {
        const evening = at(SAALBACH, '2026-12-28', 21); // 13:00 in Aspen
        expect(openingSlot(evening, ASPEN)).toEqual({ymd: '2026-12-28', minutes: 780});
    });
});

describe('nextSlot', () => {
    const noon = at(SAALBACH, '2026-12-28', 12), evening = at(SAALBACH, '2026-12-28', 21);
    const today = {ymd: '2026-12-28', minutes: 720}, tomorrow = {ymd: '2026-12-29', minutes: 600};
    it('opens on the opening time the first time', () => {
        expect(nextSlot(null, evening, SAALBACH, true)).toEqual(tomorrow);
    });
    it('keeps a time chosen the same day', () => {
        expect(nextSlot({slot: today, at: noon}, at(SAALBACH, '2026-12-28', 14), SAALBACH, true)).toBe(today);
    });
    it('gives up a time of today from before the evening when the view opens, not when the map moves', () => {
        expect(nextSlot({slot: today, at: noon}, evening, SAALBACH, true)).toEqual(tomorrow);
        expect(nextSlot({slot: today, at: noon}, evening, SAALBACH, false)).toBe(today);
    });
    it('keeps a time of today chosen in the evening', () => {
        expect(nextSlot({slot: today, at: at(SAALBACH, '2026-12-28', 18)}, evening, SAALBACH, true)).toBe(today);
    });
    it('keeps a day to come', () => {
        const next = {ymd: '2026-12-29', minutes: 780};
        expect(nextSlot({slot: next, at: noon}, evening, SAALBACH, true)).toBe(next);
    });
    it('gives up a day that has passed', () => {
        expect(nextSlot({slot: today, at: evening}, at(SAALBACH, '2026-12-29', 12), SAALBACH, false)).toEqual({ymd: '2026-12-29', minutes: 720});
    });
});
