// The search row, the bottom bar and the route planner's From and To card: they change places when the planner opens and
// closes. Each leaves to its own side and comes from there. What React took off the page leaves as a picture, as with
// sheets (sheetStage.ts), and the picture is kept: a finger that pulls the planner into its bar brings it back in.
import {CALM, frames, spring, type Spring} from './spring'
import {moves, strip} from './sheetStage'

export interface PieceKind {
    name: string;
    /** Where it goes, in px down (up when negative), and whether it fades on the way. */
    away: number;
    fades: boolean;
    /** It belongs to the open planner, and so goes when the others come. */
    planner?: boolean;
}
interface Picture {kind: PieceKind; el: HTMLElement; parent: HTMLElement; width: number; at?: Partial<CSSStyleDeclaration>}
interface Run {s: Spring; anim: Animation}
type Style = {transform: string; opacity: string};

const here = new Map<string, {kind: PieceKind; el: HTMLElement}>();
const pictures = new Map<string, Picture>();
const runs = new Map<string, Run>();
let gone: Picture[] = [];
let came: {kind: PieceKind; el: HTMLElement}[] = [];
/** How far the finger has pulled the planner into its bar, 0 to 1; null: not pulled. */
let pulled: number | null = null;
/** What is there when the app starts is in place. */
let started = false;

/** @param off  px away from its place */
const look = ({away, fades}: PieceKind, off: number): Style => ({transform: `translateY(${off}px)`, opacity: fades ? String(Math.min(1, Math.max(0, 1.4 - 1.4 * off / away))) : '1'});

/** To call when it is on the page, before it is painted, and when it leaves. `parent`: what its picture goes into, `at`: how
 *  it lies there, when that is not where it was. */
export function pieceCame(kind: PieceKind, el: HTMLElement): void {
    came.push({kind, el});
    queueMicrotask(settle);
}
export function pieceLeft(kind: PieceKind, el: HTMLElement, parent: HTMLElement, at?: Partial<CSSStyleDeclaration>): void {
    gone.push({kind, el, parent, at, width: window.innerWidth});
    queueMicrotask(settle);
}

/** Once React is done with the page. */
function settle(): void {
    const left = gone, now = came, b = pulled;
    gone = [];
    came = [];
    if (!left.length && !now.length) return;
    for (const p of left) if (!p.el.isConnected && here.get(p.kind.name)?.el === p.el) {
        here.delete(p.kind.name);
        if (moves() && p.parent.isConnected) go(p, b);
    }
    for (const {kind, el} of now) if (el.isConnected && here.get(kind.name)?.el !== el) {
        here.set(kind.name, {kind, el});
        if (moves() && started) come(kind, el, b);
    }
    started = true;
    endPull();
}

const pulledTo = (kind: PieceKind, b: number) => (kind.planner ? b : 1 - b) * kind.away;

/** Where a piece is seen now, px away from its place, and how fast it moves. */
function seen(name: string): {x: number; v: number} | null {
    const r = runs.get(name);
    return r ? r.s.at(Number(r.anim.currentTime ?? 0) / 1000) : null;
}
function stop(name: string): void {
    const r = runs.get(name);
    if (!r) return;
    runs.delete(name);
    r.anim.onfinish = null;
    r.anim.cancel();
}
function run(kind: PieceKind, el: HTMLElement, from: number, to: number, v: number, way: 'in' | 'out', then: () => void): void {
    const s = spring({from, to, v, z: CALM});
    stop(kind.name);
    if (s.end === 0) { then(); return; }
    const anim = el.animate(frames(s, x => look(kind, x)), {duration: s.end * 1000, fill: way === 'out' ? 'forwards' : 'none'});
    runs.set(kind.name, {s, anim});
    anim.onfinish = () => { stop(kind.name); then(); };
}

function go(p: Picture, b: number | null): void {
    const {kind, el} = p, at = b !== null ? {x: pulledTo(kind, b), v: 0} : seen(kind.name) ?? {x: 0, v: 0};
    strip(el);
    Object.assign(el.style, {transform: '', opacity: ''}, p.at);
    p.parent.append(el);
    pictures.set(kind.name, p);
    run(kind, el, at.x, kind.away, at.v, 'out', () => el.remove());
}
function come(kind: PieceKind, el: HTMLElement, b: number | null): void {
    const at = b !== null ? {x: pulledTo(kind, b), v: 0} : seen(kind.name) ?? {x: kind.away, v: 0};
    pictures.get(kind.name)?.el.remove();
    pictures.delete(kind.name);
    run(kind, el, at.x, 0, at.v, 'in', () => {});
}

/** What moves with a finger that pulls the planner into its bar: `b` is how far, 0 to 1. */
export function followers(): {el: HTMLElement; look: (b: number) => Style}[] {
    const list: {el: HTMLElement; look: (b: number) => Style}[] = [], part = (b: number) => Math.min(1, Math.max(0, b));
    for (const {kind, el} of here.values()) if (kind.planner) {
        stop(kind.name);
        list.push({el, look: b => look(kind, pulledTo(kind, part(b)))});
    }
    for (const {kind, el, parent, width} of pictures.values()) if (!kind.planner && parent.isConnected && width === window.innerWidth) {
        stop(kind.name);
        if (!el.isConnected) parent.append(el);
        list.push({el, look: b => look(kind, pulledTo(kind, part(b)))});
    }
    return list;
}
export function pull(b: number): void { pulled = Math.min(1, Math.max(0, b)); }
/** The planner is at rest or gone. */
export function endPull(): void {
    if (pulled === null) return;
    pulled = null;
    for (const {kind, el} of pictures.values()) if (!kind.planner && !runs.has(kind.name)) el.remove();
}
