// What bottom sheets leave behind when they close. React takes a closed sheet off the page at once; its picture is put
// back without a name, a role or a use, and slides out. So nothing in the app has to know that something still moves,
// and a sheet whose data is already gone keeps its last content on the way.
import {CALM, frames, spring} from './spring'
import {reducedMotion} from './motion'

/** float: a card that does not reach the screen's bottom edge; it rises a little and fades instead of sliding in. */
export type SheetPlace = 'edge' | 'float';

export interface Left {
    /** The same object each time for the same sheet. */
    key: object;
    el: HTMLElement;
    parent: HTMLElement;
    place: SheetPlace;
    /** Its height, px it was shifted down when it closed, and its speed (px/s). */
    h: number;
    y: number;
    v: number;
    /** Where its boxes were scrolled to; taking them off the page forgets it. */
    scrolled: Map<Element, [number, number]>;
}

interface Opened { key: object; el: HTMLElement; /** It came back from under the one that closed. */ back: boolean }

const FLOAT_MS = 200;
/** How long a covered sheet stays as it is, in ms. */
const COVER_MS = 180;
/** Under the sheets (1100), over everything they cover. */
const UNDER = '1099';

let left: Left[] = [];
let opened: Opened | null = null;
/** Which sheet a sheet came up over. */
const over = new WeakMap<object, object>();
const leaving = new Map<object, {shown: () => number; remove: () => void}>();

/** Whether anything may move at all. */
export const moves = (): boolean => !reducedMotion() && typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';

const isUnder = (key: object, top: object): boolean => {
    let at = over.get(top);
    for (let i = 0; at && i < 8; i++) {
        if (at === key) return true;
        at = over.get(at);
    }
    return false;
};

/** To call when a sheet is on the page, before it is painted. Returns how many px of it show at first: 0 comes up from
 *  the bottom, null is in place already. */
export function sheetOpened(key: object, el: HTMLElement): number | null {
    left = left.filter(l => l.key !== key); // React's strict mode takes a new sheet apart and puts it together again
    const again = leaving.get(key), before = left[left.length - 1];
    const back = !!before && isUnder(key, before.key);
    opened = {key, el, back};
    if (before && !back) over.set(key, before.key);
    if (!before) over.delete(key);
    queueMicrotask(settle);
    if (!moves()) return null;
    if (again) {
        const shown = again.shown();
        again.remove();
        return shown;
    }
    if (!back) return 0;
    // From behind the one that leaves: a taller sheet grows out of it.
    const shown = before.h - before.y;
    return shown < el.offsetHeight ? shown : null;
}

/** To call when a sheet closes or is taken off the page, before the next one opens. */
export function sheetLeft(l: Left): void {
    left.push(l);
    queueMicrotask(settle);
}

/** Once React is done with the page: what is really gone slides out, on top of the sheet it covered or under the one that covers it. */
function settle(): void {
    const all = left, top = opened;
    left = [];
    opened = null;
    if (!moves()) return;
    for (const l of all) if (!l.el.isConnected && l.parent.isConnected) slideOut(l, top && !top.back ? top.el : null);
}

function slideOut(l: Left, cover: HTMLElement | null): void {
    const {el, h} = l;
    strip(el);
    l.parent.append(el);
    for (const [box, [x, y]] of l.scrolled) { box.scrollLeft = x; box.scrollTop = y; }
    const at = (y: number) => ({transform: `translateY(${y}px)`});
    let shown = () => h - l.y, anim: Animation;
    if (cover) el.style.zIndex = UNDER;
    if (l.place === 'float') {
        anim = el.animate([{...at(l.y), opacity: 1}, {...at(l.y + 16), opacity: 0}], {duration: FLOAT_MS, easing: 'ease-out', fill: 'forwards'});
    } else if (cover) {
        // It waits until it is all but covered; what would stick out above the new sheet then goes down behind it.
        anim = el.animate([at(l.y), at(l.y)], {duration: COVER_MS});
        el.style.transform = `translateY(${l.y}px)`;
        anim.onfinish = () => {
            const s = spring({from: l.y, to: Math.max(l.y, h - cover.offsetHeight + 12), z: CALM});
            anim = el.animate(frames(s, at), {duration: Math.max(COVER_MS * 2, s.end * 1000), fill: 'forwards'});
            anim.onfinish = remove;
        };
    } else {
        const s = spring({from: l.y, to: h + 40, v: Math.max(0, l.v), z: CALM});
        anim = el.animate(frames(s, at), {duration: s.end * 1000, fill: 'forwards'});
        shown = () => Math.max(0, h - s.at(Number(anim.currentTime ?? 0) / 1000).x);
    }
    const remove = () => {
        anim.cancel();
        el.remove();
        if (leaving.get(l.key)?.remove === remove) leaving.delete(l.key);
    };
    leaving.get(l.key)?.remove();
    leaving.set(l.key, {shown, remove});
    if (!cover || l.place === 'float') anim.onfinish = remove;
}

/** Only the look stays. */
function strip(el: HTMLElement): void {
    el.setAttribute('inert', '');
    el.setAttribute('aria-hidden', 'true');
    el.classList.add('sheet-left');
    for (const e of [el, ...Array.from(el.querySelectorAll('*'))]) for (const a of ['role', 'data-testid', 'data-focus', 'aria-label', 'aria-live', 'id', 'name']) {
        if (a === 'id' && e.namespaceURI !== el.namespaceURI) continue; // a drawing's gradient is found by it
        e.removeAttribute(a);
    }
    el.querySelectorAll('iframe').forEach(f => { f.removeAttribute('src'); f.removeAttribute('srcdoc'); f.style.visibility = 'hidden'; }); // it would load again
}
