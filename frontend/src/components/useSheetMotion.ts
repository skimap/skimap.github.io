import {RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {flushSync} from 'react-dom'
import type {SheetBox} from '../map/keepInView'
import {CALM, LIVELY, Spring, frames, spring} from '../ui/spring'
import {Detent, dragBegins, dragFrom, inField, landing, speedometer, stretch} from '../ui/sheetDrag'
import {moves, sheetLeft, sheetOpened} from '../ui/sheetStage'

// How a bottom sheet moves. At rest it is laid out cut at its size, so all of it can be reached by the keyboard, the
// wheel and a screen reader. While it goes from one size to another (`moving`) it is laid out as tall as its largest
// size and shifted down, so that nothing in it has to be laid out again on the way.

interface Parts {
    sheet: RefObject<HTMLElement>;
    /** The small size's line; the rest of the sheet; the scrolling box; the footer. */
    line: RefObject<HTMLElement>;
    rest: RefObject<HTMLElement>;
    body: RefObject<HTMLElement>;
    footer: RefObject<HTMLElement>;
}

interface Options extends Parts {
    open: boolean;
    onClose: () => void;
    detent: Detent;
    setDetent: (d: Detent) => void;
    resizable: boolean;
    full: boolean;
    lifted: boolean;
    onBox?: (box: SheetBox | null) => void;
}

/** What the line and the full content both have (marked data-shared): it goes from its place in one to its place in the
 *  other, and what is around it fades. `by`: how much lower it lies in the full content. */
interface Shared { by: number; twin: HTMLElement; aroundLine: HTMLElement[]; aroundRest: HTMLElement[] }

/** Everything in `box` beside `el`, on each level between them. */
function around(el: HTMLElement, box: HTMLElement): HTMLElement[] {
    const list: HTMLElement[] = [];
    for (let e: HTMLElement | null = el; e && e !== box; e = e.parentElement) list.push(...Array.from(e.parentElement?.children ?? []).filter(x => x !== e) as HTMLElement[]);
    return list;
}

interface Flight { s: Spring; anims: Animation[]; goal: Detent }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const isWide = () => typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 640px)').matches;
/** How much of the largest size (85dvh) medium is (50dvh). */
const MEDIUM = 50 / 85;
/** How long a sheet that asked to close waits before it comes back, in ms: its owner may keep it open. */
const KEPT_MS = 120;
/** Seconds in which a thrown list loses most of its speed. */
const GLIDE_S = .325;

export function useSheetMotion(o: Options) {
    const {open, sheet, full, resizable, lifted, onBox} = o;
    const now = useRef(o);
    now.current = o;
    const [moving, setMoving] = useState(false);
    const key = useRef({}).current;
    const m = useRef({
        y: 0, h: 0, room: 0, moving: false,
        flight: null as Flight | null,
        shared: null as Shared | null,
        /** Whose style was set on the way. */
        styled: new Set<HTMLElement>(),
        held: false,
        thrown: null as number | null,
        /** Set while the sheet waits for its tall layout. */
        next: null as {shown: number; then: () => void} | null,
        watched: false,
        box: null as SheetBox | null,
        glide: 0,
    }).current;

    const at = useCallback(() => {
        const f = m.flight;
        return f ? f.s.at(Number(f.anims[0]?.currentTime ?? 0) / 1000) : {x: m.y, v: 0};
    }, [m]);

    /** How much of the sheet shows at each size it has now, in px. */
    const heights = useCallback(() => {
        const {line} = now.current, el = sheet.current!, h = el.offsetHeight;
        if (!m.moving) return {medium: h, large: h, small: undefined};
        const most = parseFloat(getComputedStyle(el).maxHeight) || h;
        return {medium: Math.min(h, Math.round(most * MEDIUM)), large: h, small: line.current?.offsetHeight};
    }, [m, sheet]);

    /** What moves with the sheet's place `y`. */
    const looks = useCallback(() => {
        const {line, rest, footer} = now.current, el = sheet.current!, list: {el: HTMLElement; look: (y: number) => Record<string, string>}[] = [
            {el, look: y => ({transform: `translateY(${y}px)`})},
        ];
        if (!m.moving) return list;
        const {medium, small} = heights(), h = el.offsetHeight;
        // The footer stays at the bottom of the screen, and leaves with the sheet below medium.
        if (footer.current) list.push({el: footer.current, look: y => ({transform: `translateY(${-clamp(y, 0, h - medium)}px)`})});
        if (small !== undefined && line.current && rest.current) {
            /** 0 at the small size, 1 at medium. */
            const up = (y: number) => clamp((h - y - small) / Math.max(1, medium - small), 0, 1);
            const fade = (els: HTMLElement[], from: number, to: number) => els.forEach(el => list.push({el, look: y => ({opacity: String(clamp((up(y) - from) / (to - from), 0, 1))})}));
            const s = m.shared;
            fade(s?.aroundLine ?? [line.current], .3, 0);
            if (!s) fade([rest.current], .25, .6);
            else {
                fade(s.aroundRest, .35, .75);
                list.push({el: s.twin, look: () => ({opacity: '0'})}, {el: rest.current, look: y => ({transform: `translateY(${-s.by * (1 - clamp(up(y) / .7, 0, 1))}px)`})});
            }
        }
        return list;
    }, [m, sheet, heights]);

    const place = useCallback((y: number) => {
        m.y = y;
        for (const {el, look} of looks()) { Object.assign(el.style, look(y)); m.styled.add(el); }
        if (m.held) sheet.current!.style.willChange = 'transform'; // the browser draws it once and then only shifts it
    }, [m, sheet, looks]);
    const clear = useCallback(() => {
        m.y = 0;
        m.styled.forEach(el => { el.style.transform = el.style.opacity = el.style.willChange = ''; });
        m.styled.clear();
    }, [m]);
    /** Looks for what both sizes have. With the content scrolled it is out of sight, and the two fade as a whole. */
    const measure = useCallback(() => {
        const {line, rest, body} = now.current;
        clear();
        m.shared = null;
        const a = line.current?.querySelector<HTMLElement>('[data-shared]'), b = rest.current?.querySelector<HTMLElement>('[data-shared]');
        if (!m.moving || !a || !b || body.current?.scrollTop) return;
        m.shared = {by: b.getBoundingClientRect().top - a.getBoundingClientRect().top, twin: a, aroundLine: around(a, line.current!), aroundRest: around(b, rest.current!)};
    }, [m, clear]);

    /** Stops the sheet where it is seen. */
    const stop = useCallback(() => {
        cancelAnimationFrame(m.glide);
        const f = m.flight;
        if (!f) return;
        const {x} = at();
        m.flight = null;
        f.anims.forEach(a => { a.onfinish = null; a.cancel(); });
        place(x);
    }, [m, at, place]);

    const report = useCallback((shown: number) => {
        const el = sheet.current, tell = now.current.onBox;
        if (!el || !tell || !m.watched) return;
        const box = {left: el.offsetLeft, top: el.offsetTop + el.offsetHeight - shown, width: el.offsetWidth}, was = m.box;
        if (was && was.left === box.left && was.top === box.top && was.width === box.width) return;
        m.box = box;
        tell(box);
    }, [m, sheet]);

    /** Back to the layout at rest; the look stays the same. */
    const settle = useCallback(() => {
        m.flight = null;
        if (m.moving) setMoving(false); else clear();
    }, [m, clear]);

    const fly = useCallback((goal: Detent, v = 0) => {
        const el = sheet.current!;
        const h = el.offsetHeight, sizes = heights(), shown = sizes[goal] ?? sizes.medium;
        const from = at().x;
        stop();
        report(shown);
        const s = spring({from, to: h - shown, v, z: now.current.full || now.current.lifted ? CALM : LIVELY});
        if (!moves() || s.end === 0) { place(h - shown); settle(); return; }
        const parts = looks();
        place(h - shown);
        const anims = parts.map(p => p.el.animate(frames(s, p.look), {duration: s.end * 1000}));
        m.flight = {s, anims, goal};
        anims[0].onfinish = settle;
    }, [m, sheet, heights, at, stop, report, looks, place, settle]);

    /** Runs `then` once the sheet can go to any size, from where it is seen now. */
    const free = useCallback((then: (v: number) => void) => {
        const el = sheet.current!, {x, v} = at();
        stop();
        if (!now.current.resizable || m.moving) return then(v);
        m.next = {shown: el.offsetHeight - x, then: () => then(v)};
        setMoving(true);
    }, [m, sheet, at, stop]);

    const go = useCallback((d: Detent) => {
        const {open, setDetent} = now.current;
        if (!open || !sheet.current || !moves() || isWide()) { setDetent(d); return; }
        free(v => { setDetent(d); fly(d, v); });
    }, [sheet, free, fly]);

    // Into the tall layout and out of it.
    useLayoutEffect(() => {
        const el = sheet.current;
        if (!el) { m.moving = false; return; }
        const was = m.moving, shown = m.h - m.y;
        m.moving = moving;
        const h = m.h = el.offsetHeight;
        if (moving && !was) {
            const next = m.next;
            m.next = null;
            measure();
            place(h - (next?.shown ?? h));
            next?.then();
        } else if (!moving && was) {
            clear();
            // The size it went to is gone, or its content changed on the way.
            if (Math.abs(h - shown) > 2 && moves() && !isWide()) { place(h - shown); fly('medium'); }
        }
    }, [moving, sheet, m, place, clear, measure, fly]);
    // A size taken without moving is no change of the content.
    useLayoutEffect(() => { if (sheet.current && !m.moving) m.h = sheet.current.offsetHeight; }, [open, o.detent, sheet, m]);

    // Opening and closing. The parent is asked for now: a closed sheet has none.
    useLayoutEffect(() => {
        const el = sheet.current, parent = el?.parentElement;
        if (!open || !el || !parent) return;
        const float = lifted || isWide();
        m.h = el.offsetHeight;
        m.thrown = null;
        const from = sheetOpened(key, el);
        if (from !== null && moves()) {
            if (float) el.animate([{transform: 'translateY(24px)', opacity: 0}, {transform: 'none', opacity: 1}], {duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)'});
            else { m.y = m.h - from; fly('medium'); }
        }
        const scrolled = new Map<Element, [number, number]>();
        const onScroll = (e: Event) => { const b = e.target as Element; scrolled.set(b, [b.scrollLeft, b.scrollTop]); };
        el.addEventListener('scroll', onScroll, true);
        return () => {
            el.removeEventListener('scroll', onScroll, true);
            cancelAnimationFrame(m.glide);
            const {x: y, v} = at(), f = m.flight;
            f?.anims.forEach(a => { a.onfinish = null; a.cancel(); });
            Object.assign(el.style, {transform: `translateY(${y}px)`});
            sheetLeft({key, el, parent, place: lifted || isWide() ? 'float' : 'edge', h: m.h, y, v: m.thrown ?? v, scrolled});
            m.styled.clear();
            Object.assign(m, {flight: null, shared: null, y: 0, held: false, next: null, thrown: null});
        };
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    // Where it lies, and what to do when its content grows or shrinks: the sheet goes there instead of jumping.
    useEffect(() => {
        const el = sheet.current;
        if (!open || !el) return;
        const room = () => (el.offsetParent as HTMLElement | null)?.clientHeight ?? 0;
        m.room = room();
        m.watched = true;
        if (!m.moving) report(el.offsetHeight);
        const gone = () => { m.watched = false; m.box = null; now.current.onBox?.(null); };
        if (typeof ResizeObserver === 'undefined') return gone;
        const ro = new ResizeObserver(() => {
            const h = el.offsetHeight, by = h - m.h, turned = room() !== m.room;
            m.h = h;
            m.room = room();
            if (!m.moving) report(h);
            if (turned) { if (m.flight) { stop(); settle(); } return; }
            if (Math.abs(by) < 2 || !moves() || isWide()) return;
            const {x, v} = at(), goal = m.flight?.goal;
            stop();
            measure();
            place(x + by);
            if (!m.held) fly(goal ?? now.current.detent, v);
        });
        ro.observe(el);
        if (el.offsetParent) ro.observe(el.offsetParent); // a turned phone moves a sheet that keeps its size
        return () => { ro.disconnect(); gone(); };
    }, [open, !!onBox]); // eslint-disable-line react-hooks/exhaustive-deps

    // The finger (phones).
    useEffect(() => {
        const el = sheet.current;
        if (!open || !el) return;
        /** base: the sheet's place when the drag began, with the finger at y0. */
        let g: {x: number; y0: number; t0: number; onBody: boolean; card: boolean; base: number; scroll: number; target: EventTarget; goal: Detent | null} | null = null;
        let speed = speedometer();
        const scrolls = () => { const b = now.current.body.current; return !!b && b.scrollHeight - b.clientHeight > 1; };
        /** Up on the content: past the largest size the rest of the pull scrolls it. */
        const over = (raw: number) => raw < 0 && !!g?.onBody && scrolls();

        const land = (v: number) => {
            const {medium, large, small} = heights(), h = el.offsetHeight;
            const sizes: [Detent | 'closed', number][] = [['closed', 0], ...(small === undefined ? [] : [['small', small] as [Detent, number]]), ['medium', medium],
                ...(large > medium + 8 ? [['large', large] as [Detent, number]] : [])];
            const goal = sizes[landing(sizes.map(s => s[1]), h - m.y, v)][0];
            if (goal !== 'closed') {
                if (now.current.resizable) now.current.setDetent(goal);
                fly(goal, v);
                return;
            }
            m.thrown = v;
            now.current.onClose();
            window.setTimeout(() => {
                if (!sheet.current || sheet.current !== el || m.thrown === null) return;
                m.thrown = null;
                fly(small === undefined ? 'medium' : 'small');
            }, KEPT_MS);
        };
        const glide = (v: number) => {
            const b = now.current.body.current;
            let last = performance.now(), top = b?.scrollTop ?? 0, left = v;
            const step = (t: number) => {
                const s = Math.min(.05, Math.max(0, t - last) / 1000);
                last = t;
                top -= left * s;
                left *= Math.exp(-s / GLIDE_S);
                if (!b || Math.abs(left) < 20 || top <= 0 || top >= b.scrollHeight - b.clientHeight) { if (b) b.scrollTop = top; return; }
                b.scrollTop = top;
                m.glide = requestAnimationFrame(step);
            };
            m.glide = requestAnimationFrame(step);
        };

        const onStart = (e: TouchEvent) => {
            if (g || e.touches.length !== 1 || isWide() || !e.target) return;
            cancelAnimationFrame(m.glide);
            if (inField(e.target)) return;
            const b = now.current.body.current;
            const goal = m.flight?.goal ?? null;
            stop(); // caught
            m.held = goal !== null;
            g = {x: e.touches[0].clientX, y0: e.touches[0].clientY, t0: e.timeStamp, onBody: b?.contains(e.target as Node) ?? false, card: false, base: 0, scroll: 0, target: e.target, goal};
            speed = speedometer();
            // On what was touched and not on the sheet: it hears of the end even when it is taken off the page meanwhile.
            g.target.addEventListener('touchend', onEnd);
            g.target.addEventListener('touchcancel', onEnd);
        };
        const drop = () => {
            g?.target.removeEventListener('touchend', onEnd);
            g?.target.removeEventListener('touchcancel', onEnd);
            g = null;
            m.held = false;
        };
        const onMove = (e: TouchEvent) => {
            if (!g) return;
            if (!g.card && e.touches.length > 1) { const goal = g.goal; drop(); if (goal) fly(goal); return; } // a pinch
            const {clientX: x, clientY: y} = e.touches[0];
            if (!g.card) {
                const dy = y - g.y0, dx = Math.abs(x - g.x), b = now.current.body.current;
                if (!dragBegins(dy)) { if (dx >= 10 && g.goal === null) drop(); return; } // still a tap, or a row that slides sideways
                const largest = !now.current.resizable || now.current.detent === 'large';
                const theirs = !e.cancelable || (g.goal === null && dx > Math.abs(dy))
                    || (g.onBody && (now.current.full || (dy > 0 ? (b?.scrollTop ?? 0) > 0 : largest && m.y < 1 && scrolls())));
                if (theirs) {
                    const goal = g.goal;
                    drop();
                    if (goal) fly(goal);
                    return;
                }
                g.card = m.held = true;
                speed.add(g.y0, g.t0);
                g.y0 = dragFrom(g.y0, y);
                g.scroll = b?.scrollTop ?? 0;
                flushSync(() => free(() => { m.held = true; }));
                g.base = m.y;
            }
            e.preventDefault();
            speed.add(y, e.timeStamp);
            const raw = g.base + y - g.y0, b = now.current.body.current;
            if (g.onBody && b) b.scrollTop = g.scroll + (over(raw) ? -raw : 0);
            place(raw >= 0 ? raw : over(raw) || now.current.full || now.current.lifted ? 0 : -stretch(-raw));
        };
        const onEnd = (e: Event) => {
            if (!g) return;
            const {card, goal, base, onBody, y0} = g;
            const v = speed.at(e.timeStamp), y = (e as TouchEvent).changedTouches?.[0]?.clientY ?? y0;
            const scrolled = card && onBody && over(base + y - y0);
            drop();
            if (!card) { if (goal) fly(goal); return; }
            if (!scrolled) return land(v);
            if (now.current.resizable) flushSync(() => now.current.setDetent('large'));
            report(el.offsetHeight);
            settle();
            glide(v);
        };
        el.addEventListener('touchstart', onStart, {passive: true});
        el.addEventListener('touchmove', onMove, {passive: false});
        return () => {
            drop();
            el.removeEventListener('touchstart', onStart);
            el.removeEventListener('touchmove', onMove);
        };
    }, [open, full, resizable]); // eslint-disable-line react-hooks/exhaustive-deps

    return {moving, go, /** For a sheet that opens or closes. */ still: useCallback(() => setMoving(false), [])};
}
