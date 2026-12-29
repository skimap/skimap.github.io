// How things in the app come to rest: a spring, so that they carry on with the finger's speed and can be caught at any
// moment. It is worked out as a formula and not stepped, because the browser plays it by itself from keyframes: a card
// then moves evenly even while the map draws or its content is still being built.

/** How long one swing takes, in s: smaller is quicker. */
const SETTLE_S = .42;
/** Damping: 1 comes to rest without going past its goal, less goes a little past it. */
export const LIVELY = .82;
export const CALM = 1;
/** Switches, choices and buttons. */
export const SMALL = {r: .35, z: .784};
/** Lists and messages. */
export const POP = {r: .42, z: .808};
/** Fades, in ms. */
export const FADE_MS = 350;

export interface Spring {
    /** Place and speed (per second) at `s` seconds. */
    at(s: number): {x: number; v: number};
    /** Seconds until it rests. */
    end: number;
}

export function spring({from, to, v = 0, z = LIVELY, r = SETTLE_S}: {from: number; to: number; v?: number; z?: number; r?: number}): Spring {
    const w = 2 * Math.PI / r, d = from - to, a = z * w;
    const wd = w * Math.sqrt(Math.max(0, 1 - z * z));
    const free = wd > 0
        ? (s: number) => {
            const e = Math.exp(-a * s), cos = Math.cos(wd * s), sin = Math.sin(wd * s);
            return {x: to + e * (d * cos + (v + a * d) / wd * sin), v: e * (v * cos - (a * v + w * w * d) / wd * sin)};
        }
        : (s: number) => {
            const e = Math.exp(-w * s), b = v + w * d;
            return {x: to + (d + b * s) * e, v: (v - w * b * s) * e};
        };
    let end = 0;
    for (let s = 0; s < 3; s += 1 / 60) {
        const p = free(s);
        if (Math.abs(p.x - to) > .4 || Math.abs(p.v) > 12) end = s + 1 / 60;
    }
    return {at: s => s <= 0 ? {x: from, v} : s >= end ? {x: to, v: 0} : free(s), end};
}

/** What the browser plays: a value for each sixtieth of a second, the first and the last included. */
export function frames<T>(s: Spring, each: (x: number) => T): T[] {
    const n = Math.max(1, Math.ceil(s.end * 60));
    return Array.from({length: n + 1}, (_, i) => each(s.at(s.end * i / n).x));
}

/** A spring from 0 to 1 for a CSS transition: its duration and its `linear()` curve. */
export function curve(feel: {r: number; z: number}): {ms: number; easing: string} {
    const s = spring({from: 0, to: 100, ...feel}), n = 24;
    const at = (i: number) => String(Number((s.at(s.end * i / n).x / 100).toFixed(3)));
    return {ms: Math.round(s.end * 1000), easing: `linear(${Array.from({length: n + 1}, (_, i) => at(i)).join(', ')})`};
}
