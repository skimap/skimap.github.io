// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react'
import {StrictMode, useRef, useState} from 'react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {forgetAll, remember} from '../ui/sheetMemory'
import BottomSheet from './BottomSheet'
import {useBarMotion} from './useBarMotion'
import {useGlide} from './useGlide'
import {BOTTOM, POINTS, usePiece} from './usePiece'

// jsdom lays nothing out: heights come from here, and the browser's animations are played by hand.
const LARGE = 690, MEDIUM = 406, SMALL = 196, SCREEN = 812, BAR = 52, ABOVE = 64;
/** How far the finger goes from the small size to the bar. */
const WAY = SMALL - BAR - ABOVE;
interface Anim { el: HTMLElement; frames: Record<string, string>[]; ms: number; currentTime: number; onfinish: (() => void) | null; cancel: () => void; dead: boolean }
let anims: Anim[] = [], calm = false, wide = false, top = 0, above = 64;
const own = (name: string) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)!;
const real = {offsetHeight: own('offsetHeight'), clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')!, offsetTop: own('offsetTop'), offsetLeft: own('offsetLeft'), offsetParent: own('offsetParent')};
const say = (name: string, get: (el: HTMLElement) => unknown) => Object.defineProperty(HTMLElement.prototype, name, {configurable: true, get(this: HTMLElement) { return get(this); }});

beforeEach(() => {
    calm = wide = false; anims = []; top = 100; above = ABOVE;
    remember('t', {detent: 'small'});
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance']});
    vi.stubGlobal('matchMedia', (q: string) => ({matches: q.includes('reduced-motion') ? calm : wide}));
    say('offsetHeight', el => el.classList.contains('bottom-sheet') ? (el.className.includes('max-h-[85vh] supports') ? LARGE : el.querySelector('.overflow-y-auto') ? MEDIUM : SMALL)
        : el.dataset.testid === 'bar' ? BAR : el.className.includes('pt-4') ? SMALL : 0);
    say('clientHeight', () => SCREEN);
    say('offsetTop', el => el.dataset.testid === 'bar' ? SCREEN - above - BAR : el.dataset.testid === 'glides' ? top : 0);
    say('offsetLeft', el => el.dataset.testid === 'bar' ? 8 : 0);
    say('offsetParent', el => el.isConnected ? el.parentElement : null);
    Element.prototype.animate = function (this: HTMLElement, frames: unknown, o: unknown) {
        const a: Anim = {el: this, frames: frames as Record<string, string>[], ms: (o as {duration: number}).duration, currentTime: 0, onfinish: null, dead: false, cancel: () => { a.dead = true; }};
        anims.push(a);
        return a as unknown as Animation;
    };
});
afterEach(async () => {
    cleanup();
    await act(async () => { await Promise.resolve(); });
    forgetAll();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    for (const [name, d] of Object.entries(real)) if (name === 'clientHeight') delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]; else Object.defineProperty(HTMLElement.prototype, name, d);
    delete (Element.prototype as {animate?: unknown}).animate;
});

const flush = () => act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
const arrive = async () => {
    await flush();
    for (let i = 0; i < 5; i++) {
        const now = anims.filter(a => !a.dead);
        anims = [];
        act(() => now.forEach(a => { a.dead = true; a.onfinish?.(); }));
        await flush();
    }
};
/** Every motion on the way gets `ms` on. */
const later = (ms: number) => anims.forEach(a => { a.currentTime = Math.min(a.ms, a.currentTime + ms); });
const live = (el: Element | null) => anims.filter(a => !a.dead && a.el === el).pop();
const y = (style: {transform?: string} | undefined) => parseFloat(/translateY\((.*?)px\)/.exec(style?.transform ?? '')?.[1] ?? '0');
const from = (el: Element | null) => y(live(el)!.frames[0]);
const goal = (el: Element | null) => y(live(el)!.frames[live(el)!.frames.length - 1]);
const pictures = () => document.querySelectorAll('.sheet-left');
const dialog = () => screen.queryByRole('dialog');
const bar = () => screen.queryByTestId('bar');

let clock = 0;
const touch = (el: Element, type: string, at: number, ms = 16) => {
    const e = new Event(type, {bubbles: true, cancelable: true}), points = [{clientX: 100, clientY: at}];
    clock += ms;
    Object.defineProperties(e, {touches: {value: type === 'touchend' ? [] : points}, changedTouches: {value: points}, timeStamp: {value: clock}});
    act(() => { el.dispatchEvent(e); });
    return e;
};

function Bar({onOpen}: {onOpen: () => void}) {
    const box = useRef<HTMLDivElement>(null);
    useBarMotion(box, true, onOpen);
    return <div ref={box} data-testid="bar"><button onClick={onOpen}>open</button></div>;
}
function Points() {
    const el = useRef<HTMLDivElement>(null);
    usePiece(el, POINTS);
    return <div ref={el} data-testid="points"/>;
}
function Bottom({visible}: {visible: boolean}) {
    const el = useRef<HTMLElement>(null);
    usePiece(el, BOTTOM, visible);
    return visible ? <nav ref={el} data-testid="bottom"/> : null;
}
/** The planner and what it changes places with. */
function App({starts = true, planned = true}) {
    const [open, setOpen] = useState(starts), [kept, setKept] = useState(planned);
    return (
        <div>
            {open && <Points/>}
            <BottomSheet open={open} onClose={() => setOpen(false)} title="Route" size="resizable" footer={<i>foot</i>} memory="t" folds bar={planned ? {face: 'ten minutes', height: BAR, bottom: ABOVE} : undefined}
                         small={{text: '18 min'}} shrink="a">steps</BottomSheet>
            <Bottom visible={!open}/>
            {!open && kept && <Bar onOpen={() => setOpen(true)}/>}
            <button onClick={() => setKept(false)}>clear</button>
            <button onClick={() => setOpen(o => !o)}>toggle</button>
        </div>
    );
}
const shown = async (node = <App/>) => { render(node); await arrive(); };
const line = () => screen.getByRole('button', {name: '18 min'});
/** Pulls the small card this far down. */
const pull = (px: number, up = true) => {
    const el = line();
    touch(el, 'touchstart', 700);
    for (let d = 10; d <= px; d += 10) touch(el, 'touchmove', 700 + d);
    touch(el, 'touchmove', 700 + px);
    if (up) touch(el, 'touchend', 700 + px, 300);
};

describe('the planner and its bar', () => {
    it('is there at once when the finger lets go, unseen until the card has become it', async () => {
        await shown();
        pull(60);
        await flush();
        expect(dialog()).toBeNull();
        expect(bar()!.style.opacity).toBe('0');
        const [card] = pictures();
        expect(y(live(card)!.frames[0])).toBe(LARGE - SMALL + 52); // the first 8 px tell a pull from a tap
        expect(goal(card)).toBe(LARGE - BAR - ABOVE);
        expect(screen.queryAllByText('ten minutes')).toHaveLength(0);
        await arrive();
        expect(bar()!.style.opacity).toBe('');
        expect(pictures()).toHaveLength(0);
    });
    it('rises to a bar that lies higher than the finger was told', async () => {
        await shown();
        above = 190; // the time slider of the sun view is under it
        pull(60);
        await flush();
        const card = Array.from(pictures()).find(p => p.classList.contains('bottom-sheet'))!, black = document.querySelector('.fold-black');
        expect(goal(card)).toBe(LARGE - BAR - ABOVE);
        expect([from(black), goal(black)]).toEqual([0, ABOVE - 190]);
        await arrive();
        expect(bar()!.style.opacity).toBe('');
    });
    it('follows the finger into the bar: black, with the From and To card out and the bottom bar in', async () => {
        await shown();
        fireEvent.click(screen.getByText('toggle')); await arrive();
        fireEvent.click(screen.getByText('toggle')); await arrive(); // the bottom bar has been there
        pull(8 + WAY / 2, false);
        const black = document.querySelector<HTMLElement>('[data-fold=black]')!;
        expect(black.style.opacity).toBe('1');
        expect(y(screen.getByTestId('points').style)).toBeCloseTo(POINTS.away / 2);
        const [bottom] = pictures();
        expect(y((bottom as HTMLElement).style)).toBeCloseTo(BOTTOM.away / 2);
        // and back, when it lets go too early
        touch(line(), 'touchmove', 705);
        touch(line(), 'touchend', 705, 300);
        await arrive();
        expect(dialog()).not.toBeNull();
        expect(pictures()).toHaveLength(0);
        expect(screen.getByTestId('points').style.transform).toBe('');
        expect(document.querySelector('.fold-black')).toBeNull();
    });
    it('lets the pieces go on from where the finger left them', async () => {
        await shown();
        pull(8 + WAY * .7);
        await flush();
        expect(from(screen.getByTestId('bottom'))).toBeCloseTo(BOTTOM.away * .3);
        expect(goal(screen.getByTestId('bottom'))).toBe(0);
    });
    it('closes into the bar with a tap too', async () => {
        await shown();
        fireEvent.click(line()); await arrive();
        fireEvent.click(screen.getByRole('button', {name: /close|bezárás/i}));
        await flush();
        expect(bar()!.style.opacity).toBe('0');
        const card = Array.from(pictures()).find(p => p.classList.contains('bottom-sheet'))!;
        expect([from(card), goal(card)]).toEqual([0, MEDIUM - BAR - ABOVE]);
        await arrive();
    });
    it('grows out of the bar', async () => {
        await shown(<App starts={false}/>);
        fireEvent.click(screen.getByText('open'));
        await flush();
        expect([from(dialog()), goal(dialog())]).toEqual([WAY, 0]);
        expect(live(dialog())!.frames[0].opacity).toBe('0');
        expect(from(screen.getByTestId('points'))).toBe(POINTS.away);
        await arrive();
        expect(document.querySelector('.fold-black')).toBeNull();
        expect(dialog()!.style.opacity).toBe('');
    });
    it('grows on from where it was when it is opened on its way into the bar', async () => {
        await shown();
        pull(60);
        await flush();
        later(60);
        const card = Array.from(pictures()).find(p => p.classList.contains('bottom-sheet'))!, run = live(card)!;
        const seen = y(run.frames[Math.round(60 / run.ms * (run.frames.length - 1))]) - (LARGE - SMALL);
        fireEvent.click(bar()!.querySelector('button')!);
        await flush();
        expect(Math.abs(from(dialog()) - seen)).toBeLessThan(6);
        expect(card.isConnected).toBe(false);
        await arrive();
        expect(pictures()).toHaveLength(0);
    });
    it('comes up under the finger that pulls the bar, and goes back when it is let go early', async () => {
        await shown(<App starts={false}/>);
        const knob = screen.getByText('open');
        touch(knob, 'touchstart', 730);
        expect(touch(knob, 'touchmove', 718).defaultPrevented).toBe(true);
        await flush();
        expect(y(dialog()!.style)).toBe(LARGE - SMALL + WAY - 4);
        touch(knob, 'touchmove', 682);
        expect(y(dialog()!.style)).toBe(LARGE - SMALL + WAY - 40);
        touch(knob, 'touchmove', 720);
        touch(knob, 'touchend', 720, 300);
        await arrive();
        expect(dialog()).toBeNull();
        expect(bar()!.style.opacity).toBe('');
        touch(screen.getByText('open'), 'touchstart', 730);
        [718, 600, 500].forEach(at => touch(knob, 'touchmove', at)); // not this finger's: nothing opens
        expect(dialog()).toBeNull();
    });
    it('slides out as before when no route is planned', async () => {
        await shown(<App planned={false}/>);
        fireEvent.click(screen.getByText('toggle'));
        await flush();
        const card = Array.from(pictures()).find(p => p.classList.contains('bottom-sheet'))!;
        expect(goal(card)).toBeGreaterThan(SMALL);
        expect(document.querySelector('.fold-black')).toBeNull();
        await arrive();
        expect(pictures()).toHaveLength(0);
    });
    it('fades a bar that is cleared, also when the card is still turning into it', async () => {
        await shown();
        pull(60);
        await flush();
        fireEvent.click(screen.getByText('clear'));
        await flush();
        expect(document.querySelectorAll('.bottom-sheet')).toHaveLength(0);
        await arrive();
        expect(pictures()).toHaveLength(0);
    });
    it('is all in place with reduced motion, and on a laptop', async () => {
        for (const set of [() => { calm = true; }, () => { calm = false; wide = true; }]) {
            set();
            render(<StrictMode><App starts={false}/></StrictMode>);
            await arrive();
            anims = [];
            fireEvent.click(screen.getByText('open'));
            await flush();
            // On a laptop the bar only sinks a little and fades.
            expect(anims.filter(a => a.el !== dialog() && !(wide && a.el.classList.contains('sheet-left')))).toHaveLength(0);
            expect(document.querySelector('.fold-black')).toBeNull();
            fireEvent.click(screen.getByText('toggle'));
            await flush();
            expect(bar()!.style.opacity).toBe('');
            await arrive();
            cleanup();
        }
    });
});

describe('what glides', () => {
    function Row({n}: {n: number}) {
        const el = useRef<HTMLDivElement>(null);
        useGlide(el);
        return <div><div ref={el} data-testid="glides">{n}</div></div>;
    }
    it('goes to its new place from where it is seen, and stays after a turn of the phone', () => {
        const {rerender} = render(<Row n={1}/>), row = screen.getByTestId('glides');
        expect(anims).toHaveLength(0);
        top = 180;
        rerender(<Row n={2}/>);
        expect([from(row), goal(row)]).toEqual([-80, 0]);
        later(10_000);
        top = 100;
        rerender(<Row n={3}/>);
        expect(from(row)).toBe(80);
        anims = [];
        top = 300;
        vi.stubGlobal('innerWidth', 900);
        rerender(<Row n={4}/>);
        expect(anims).toHaveLength(0);
    });
    it('goes along sideways with a panel on a laptop, and not up or down', () => {
        wide = true;
        let left = 8;
        Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {configurable: true, get(this: HTMLElement) { return this.dataset.testid === 'glides' ? left : 0; }});
        function Key({n}: {n: number}) {
            const el = useRef<HTMLDivElement>(null);
            useGlide(el, 'left');
            return <div><div ref={el} data-testid="glides">{n}</div></div>;
        }
        const {rerender} = render(<Key n={1}/>);
        left = 444;
        top = 300;
        rerender(<Key n={2}/>);
        expect(anims).toHaveLength(1);
        expect([anims[0].frames[0].transform, anims[0].frames[anims[0].frames.length - 1].transform]).toEqual(['translateX(-436px)', 'translateX(0px)']);
        delete (HTMLElement.prototype as {offsetLeft?: number}).offsetLeft;
        anims = [];
        rerender(<Row n={3}/>);
        expect(anims).toHaveLength(0);
    });
});
