// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {createSlotStore} from '../sun/slot'
import TimeSlider, {dragTime, keyMinutes} from './TimeSlider'

afterEach(cleanup);
const BOX = {left: 10, width: 556}; // 540 px of way for 540 minutes: a pixel is a minute, 8:00 is at 18

describe('dragTime', () => {
    it('takes hold of the knob where the finger is, so nothing jumps', () => {
        const move = dragTime(18 + 60 + 20, BOX, 540); // 20 px beside the knob at 9:00
        expect(move(98)).toBeCloseTo(540);
        expect(move(98.5)).toBeCloseTo(540.5);
    });
    it('brings the knob to a finger further away', () => {
        expect(dragTime(318, BOX, 540)(318)).toBeCloseTo(780);
    });
    it('stays within the day', () => {
        const move = dragTime(18, BOX, 480);
        expect(move(-500)).toBe(480);
        expect(move(5000)).toBe(1020);
    });
});

describe('keyMinutes', () => {
    it('goes by ten minutes, and from between two steps to the next one', () => {
        expect([keyMinutes('ArrowRight', 600), keyMinutes('ArrowLeft', 600)]).toEqual([610, 590]);
        expect([keyMinutes('ArrowRight', 603.4), keyMinutes('ArrowLeft', 603.4)]).toEqual([610, 600]);
        expect([keyMinutes('Home', 600), keyMinutes('End', 600), keyMinutes('ArrowRight', 1020)]).toEqual([480, 1020, 1020]);
        expect(keyMinutes('Tab', 600)).toBeNull();
    });
});

describe('TimeSlider', () => {
    function setup() {
        const slot = createSlotStore({ymd: '2026-01-15', minutes: 540});
        const onChange = vi.fn((minutes: number) => slot.set({ymd: '2026-01-15', minutes}));
        render(<TimeSlider slot={slot} onChange={onChange} label="Time"/>);
        const el = screen.getByRole('slider');
        el.getBoundingClientRect = () => ({...BOX, top: 0, height: 44, right: 566, bottom: 44, x: 10, y: 0, toJSON: () => ({})});
        return {slot, el};
    }
    const touch = (x: number, identifier = 1) => ({changedTouches: [{identifier, clientX: x, clientY: 20}]});

    it('follows a finger from its first pixel, by parts of a minute, and keeps the browser out', () => {
        const {slot, el} = setup();
        expect(fireEvent.touchStart(el, touch(78))).toBe(false); // prevented
        fireEvent.touchMove(el, touch(79.5));
        expect(slot.get().minutes).toBeCloseTo(541.5);
        fireEvent.touchMove(el, touch(300, 2)); // another finger
        expect(slot.get().minutes).toBeCloseTo(541.5);
        fireEvent.touchEnd(el, touch(79.5));
        fireEvent.touchMove(el, touch(200));
        expect(slot.get().minutes).toBeCloseTo(541.5);
    });
    it('reads the time in whole minutes and moves by keys', () => {
        const {slot, el} = setup();
        fireEvent.touchStart(el, touch(78));
        fireEvent.touchMove(el, touch(81.7));
        expect(el.getAttribute('aria-valuetext')).toBe('9:03');
        fireEvent.keyDown(el, {key: 'ArrowRight'});
        expect(slot.get().minutes).toBe(550);
    });
});
