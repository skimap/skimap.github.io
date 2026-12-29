// How a card turns into the bar it leaves behind: from its small size on a black shape comes over it, draws in its
// sides, lets go of the bottom edge and is the bar. Only shifts, scales and fades: those the browser plays beside the
// page's own work, while a clip or a height would wait for the map to draw and fall behind the rest.
// Pure functions of the card's place, so the finger and a spring move it alike.
import {stretch} from './sheetDrag'

/** Where a bar lies, in px from the bottom and the side of what the card lies in. */
export interface BarBox {bottom: number; height: number; side: number}

export type Look = {transform: string; opacity?: string};
export interface Fold {
    /** The card's place `y` at which it is the bar. */
    end: number;
    /** 0: still the card, 1: the bar. */
    bar(y: number): number;
    card(y: number): Look;
    /** The black shape as a whole, and in it its rounded ends, what is between them, and the bar's own text. */
    black(y: number): Look;
    top(y: number): Look;
    mid(y: number): Look;
    low(y: number): Look;
    face(y: number): Look;
}

/** The shortest pull that takes the card into the bar, in px. */
const LEAST = 70;
/** The height of a rounded end and of the part between them before it is stretched, as in index.css (.fold-black). */
const END = 26, MID = 100;
/** So far along, the black covers the card and stays on its edges; only then it draws in, and the card is gone. */
const COVERED = .3;
const part = (x: number) => String(Math.min(1, Math.max(0, x)));

/** @param h      the card's laid out height
 *  @param width  and its width
 *  @param start  how much of it shows when it begins to turn into the bar */
export function fold(h: number, width: number, start: number, box: BarBox): Fold {
    const barTop = box.bottom + box.height, way = Math.max(LEAST, start - barTop), from = h - start;
    const raw = (y: number) => Math.max(0, (y - from) / way), bar = (y: number) => Math.min(1, raw(y));
    /** The upper and the lower edge, in px above the bottom. */
    const upper = (y: number) => raw(y) === 0 ? h - y : raw(y) <= 1 ? start + (barTop - start) * raw(y) : barTop - stretch((raw(y) - 1) * way);
    /** How far the edges have drawn in. */
    const drawn = (y: number) => Math.max(0, (bar(y) - COVERED) / (1 - COVERED));
    const lower = (y: number) => raw(y) <= 1 ? box.bottom * drawn(y) : upper(y) - box.height;
    const up = (px: number) => `translateY(${-px}px)`;
    return {
        end: from + way,
        bar,
        card: y => ({transform: `translateY(${h - upper(y)}px)`, opacity: part((COVERED + .1 - raw(y)) / .1)}),
        black: y => ({transform: `scaleX(${1 - 2 * box.side * drawn(y) / Math.max(1, width)})`, opacity: part(raw(y) / COVERED)}),
        top: y => ({transform: up(upper(y) - END)}),
        // one px into each end, so that no line shows between them
        mid: y => ({transform: `${up(lower(y) + END - 1)} scaleY(${Math.max(0, upper(y) - lower(y) - 2 * END + 2) / MID})`}),
        low: y => ({transform: up(lower(y))}),
        face: y => ({transform: up(upper(y) - box.height), opacity: part((raw(y) - .45) / .45)}),
    };
}

/** The elements of the black shape, in the order of `BLACK`. */
export const BLACK = ['black', 'top', 'mid', 'low', 'face'] as const;
export const blackParts = (root: HTMLElement, f: Fold): {el: HTMLElement; look: (y: number) => Look}[] =>
    BLACK.flatMap(name => { const el = root.querySelector<HTMLElement>(`[data-fold=${name}]`); return el ? [{el, look: f[name]}] : []; });
