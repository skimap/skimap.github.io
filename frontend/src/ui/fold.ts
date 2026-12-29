// How a card turns into the bar it leaves behind: from its small size on it draws in its sides, lets go of the bottom
// edge and turns black. A pure function of the card's place, so the finger and a spring move it alike.
import {stretch} from './sheetDrag'

/** Where a bar lies, in px from the bottom and the side of what the card lies in. */
export interface BarBox {bottom: number; height: number; side: number}

type Look = {transform: string; clipPath: string};
export interface Fold {
    /** The card's place `y` at which it is the bar. */
    end: number;
    /** 0: still the card, 1: the bar, and past it when pulled further. */
    bar(y: number): number;
    sheet(y: number): Look;
    /** The black over the card's content, and the bar's own text on it. */
    dark(y: number): {opacity: string};
    text(y: number): {opacity: string};
}

/** The shortest pull that takes the card into the bar, in px. */
const LEAST = 70;
/** As in tailwind.config.js, borderRadius.sheet. */
const ROUND = 20;
const part = (x: number) => String(Math.min(1, Math.max(0, x)));

/** @param h      the card's laid out height
 *  @param start  how much of it shows when it begins to turn into the bar */
export function fold(h: number, start: number, box: BarBox): Fold {
    const top = box.bottom + box.height, way = Math.max(LEAST, start - top), from = h - start;
    const bar = (y: number) => Math.max(0, (y - from) / way);
    return {
        end: from + way,
        bar,
        sheet(y) {
            const b = bar(y);
            if (b === 0) return {transform: `translateY(${y}px)`, clipPath: 'none'};
            const shown = b <= 1 ? start + (top - start) * b : top - stretch((b - 1) * way);
            const gap = b <= 1 ? box.bottom * b : shown - box.height;
            return {transform: `translateY(${h - shown}px)`, clipPath: `inset(0px ${box.side * Math.min(1, b)}px ${h - shown + gap}px round ${ROUND}px)`};
        },
        dark: y => ({opacity: part(bar(y) / .55)}),
        text: y => ({opacity: part((bar(y) - .45) / .45)}),
    };
}
