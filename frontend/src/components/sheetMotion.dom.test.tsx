// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react'
import {StrictMode} from 'react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {spring} from '../ui/spring'
import {forgetAll} from '../ui/sheetMemory'
import BottomSheet from './BottomSheet'

// jsdom lays nothing out: the sheet is as tall as its size says, and the browser's animations are played by hand.
const LARGE = 690, MEDIUM = 406, SMALL = 194;
interface Anim { el: HTMLElement; frames: Record<string, string>[]; currentTime: number; onfinish: (() => void) | null; cancel: () => void; dead: boolean }
let anims: Anim[] = [];
let calm = false;
const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!;

beforeEach(() => {
    calm = false;
    anims = [];
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance']});
    vi.stubGlobal('matchMedia', (q: string) => ({matches: q.includes('reduced-motion') && calm}));
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {configurable: true, get(this: HTMLElement) {
        if (!this.isConnected) return 0;
        if (this.classList.contains('bottom-sheet')) return this.className.includes('max-h-[85vh] supports') ? LARGE : this.querySelector('.overflow-y-auto') ? MEDIUM : SMALL;
        return this.className.includes('pt-4') ? SMALL : 0;
    }});
    Element.prototype.animate = function (this: HTMLElement, frames: unknown) {
        const a: Anim = {el: this, frames: frames as Record<string, string>[], currentTime: 0, onfinish: null, dead: false, cancel: () => { a.dead = true; }};
        anims.push(a);
        return a as unknown as Animation;
    };
});
afterEach(() => {
    cleanup();
    forgetAll();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', height);
    delete (Element.prototype as {animate?: unknown}).animate;
});

/** Everything that moves arrives. */
const arrive = () => act(async () => {
    for (let i = 0; i < 5; i++) {
        const now = anims.filter(a => !a.dead);
        anims = [];
        now.forEach(a => { a.dead = true; a.onfinish?.(); });
        await Promise.resolve();
    }
});
const flush = () => act(async () => { await Promise.resolve(); });
const dialog = () => screen.getByRole('dialog');
const at = (el: Element = dialog()) => parseFloat(/translateY\((.*)px\)/.exec((el as HTMLElement).style.transform)?.[1] ?? '0');
const copies = () => document.querySelectorAll('.sheet-left');

let clock = 0;
const touch = (el: Element, type: string, y: number, ms = 16, x = 100) => {
    const e = new Event(type, {bubbles: true, cancelable: true});
    clock += ms;
    const points = [{clientX: x, clientY: y}];
    Object.defineProperties(e, {touches: {value: type === 'touchend' ? [] : points}, changedTouches: {value: points}, timeStamp: {value: clock}});
    act(() => { el.dispatchEvent(e); });
    return e;
};
/** Pulls `el` through the heights; the finger rests before it lets go unless `flick`. */
const pull = (el: Element, ys: number[], o: {hold?: boolean; flick?: boolean} = {}) => {
    touch(el, 'touchstart', ys[0]);
    ys.slice(1).forEach(y => touch(el, 'touchmove', y));
    if (!o.hold) touch(el, 'touchend', ys[ys.length - 1], o.flick ? 5 : 300);
};
const sheet = (over: Partial<Parameters<typeof BottomSheet>[0]> = {}) => <BottomSheet open onClose={vi.fn()} title="Route" size="resizable" footer={<i>foot</i>} {...over}>{over.children ?? 'steps'}</BottomSheet>;
const head = () => screen.getByRole('heading', {name: 'Route'});
const shown = async (node: Parameters<typeof render>[0]) => { const r = render(node); await arrive(); return r; };

describe('a bottom sheet under the finger', () => {
    it('comes up from below the screen', async () => {
        render(sheet());
        expect(anims[0].frames[0].transform).toBe(`translateY(${MEDIUM}px)`);
        expect(anims[0].frames[anims[0].frames.length - 1].transform).toBe('translateY(0px)');
        await arrive();
        expect(at()).toBe(0);
    });
    it('follows it up and down without a step, with the footer at the bottom of the screen', async () => {
        await shown(sheet());
        pull(head(), [500, 492], {hold: true});
        expect(at()).toBe(LARGE - MEDIUM);
        touch(head(), 'touchmove', 400);
        expect(at()).toBe(LARGE - MEDIUM - 92);
        const foot = screen.getByText('foot').parentElement!.parentElement!;
        expect(at(foot)).toBe(-(LARGE - MEDIUM - 92));
        touch(head(), 'touchmove', 542);
        expect(at()).toBe(LARGE - MEDIUM + 50);
        expect(at(foot)).toBe(-(LARGE - MEDIUM));
    });
    it('settles at the size it is nearest to, laid out as before', async () => {
        await shown(sheet());
        pull(head(), [500, 492, 300]);
        expect(dialog().className).toContain('max-h-[85vh] supports');
        await arrive();
        expect(at()).toBe(0);
        pull(head(), [200, 208, 460]);
        await arrive();
        expect(dialog().className).toContain('max-h-[50vh]');
        expect(at()).toBe(0);
    });
    it('gives a little past its largest size and comes back', async () => {
        await shown(sheet({size: 'card'}));
        pull(head(), [500, 492, 292], {hold: true});
        expect(at()).toBeLessThan(-30);
        expect(at()).toBeGreaterThan(-90);
        touch(head(), 'touchend', 292, 300);
        await arrive();
        expect(at()).toBe(0);
    });
    it('can be caught on its way, where it is seen', async () => {
        await shown(sheet());
        pull(head(), [500, 492, 300]);
        const from = LARGE - MEDIUM - 192;
        anims.filter(a => !a.dead).forEach(a => { a.currentTime = 100; });
        touch(head(), 'touchstart', 300);
        expect(at()).toBeCloseTo(spring({from, to: 0}).at(.1).x, 3);
        const was = at();
        touch(head(), 'touchmove', 310);
        touch(head(), 'touchmove', 330);
        expect(at()).toBeCloseTo(was + 20, 3);
    });
    it('moves the card with a pull on its content first, then scrolls it', async () => {
        await shown(sheet());
        const body = screen.getByText('steps');
        Object.defineProperties(body, {scrollHeight: {value: 2000}, clientHeight: {value: 500}});
        pull(body, [700, 692, 592], {hold: true});
        expect(at()).toBe(LARGE - MEDIUM - 100);
        expect(body.scrollTop).toBe(0);
        touch(body, 'touchmove', 692 - (LARGE - MEDIUM) - 40);
        expect(at()).toBe(0);
        expect(body.scrollTop).toBe(40);
        touch(body, 'touchend', 368, 300);
        await arrive();
        expect(dialog().className).toContain('max-h-[85vh] supports');
        expect(touch(body, 'touchstart', 600).defaultPrevented).toBe(false);
        expect(touch(body, 'touchmove', 580).defaultPrevented).toBe(false); // the phone scrolls it by itself
        touch(body, 'touchend', 580);
    });
    it('leaves a row that slides sideways and a field alone', async () => {
        await shown(sheet({children: <input aria-label="name"/>}));
        touch(head(), 'touchstart', 500);
        expect(touch(head(), 'touchmove', 510, 16, 140).defaultPrevented).toBe(false);
        touch(head(), 'touchend', 510);
        const field = screen.getByLabelText('name');
        touch(field, 'touchstart', 500);
        expect(touch(field, 'touchmove', 400).defaultPrevented).toBe(false);
        expect(at()).toBe(0);
    });
    it('a whole-screen page is pulled down by its header and not by its content', async () => {
        const onClose = vi.fn();
        await shown(sheet({size: 'full', onClose}));
        expect(touch(screen.getByText('steps'), 'touchstart', 300).defaultPrevented).toBe(false);
        expect(touch(screen.getByText('steps'), 'touchmove', 400).defaultPrevented).toBe(false);
        touch(screen.getByText('steps'), 'touchend', 400);
        pull(head(), [20, 28, 380]);
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

describe('a small size', () => {
    const small = {text: '18 min'};
    it('shows both only on the way, and only the one it goes to can be used', async () => {
        await shown(sheet({small, shrink: 'a'}));
        expect(screen.queryByText('steps')).toBeNull();
        fireEvent.click(screen.getByRole('button', {name: '18 min'}));
        expect(screen.getByText('18 min').closest('[inert]')).toBeTruthy();
        expect(screen.getByText('steps').closest('[inert]')).toBeNull();
        expect(document.activeElement).toBe(head());
        await arrive();
        expect(screen.queryByText('18 min')).toBeNull();
        expect(screen.getByText('steps')).toBeTruthy();
    });
    it('is where a sheet pulled down from medium goes', async () => {
        const onClose = vi.fn();
        await shown(sheet({small, onClose}));
        pull(head(), [500, 508, 680]);
        await arrive();
        expect(screen.queryByText('steps')).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe('closing', () => {
    it('slides a picture out that nobody can use, with its last content', async () => {
        const {rerender} = await shown(sheet());
        rerender(<BottomSheet open={false} onClose={vi.fn()} title="">{null}</BottomSheet>);
        await flush();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(copies()).toHaveLength(1);
        expect(copies()[0].textContent).toContain('steps');
        expect(copies()[0].hasAttribute('inert')).toBe(true);
        await arrive();
        expect(copies()).toHaveLength(0);
    });
    it('does the same when its owner takes it off the page', async () => {
        const {rerender} = await shown(<div>{sheet()}</div>);
        rerender(<div/>);
        await flush();
        expect(copies()).toHaveLength(1);
    });
    it('goes on from where the finger threw it', async () => {
        const onClose = vi.fn(() => rerender(sheet({open: false})));
        const {rerender} = await shown(sheet({onClose}));
        pull(head(), [500, 508, 540, 580], {flick: true});
        await flush();
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(anims.find(a => a.el === copies()[0])?.frames[0].transform).toBe(`translateY(${LARGE - MEDIUM + 72}px)`);
    });
    it('comes back when its owner keeps it open', async () => {
        await shown(sheet());
        pull(head(), [500, 508, 580], {flick: true});
        anims = [];
        act(() => { vi.advanceTimersByTime(200); });
        expect(anims[0].frames[anims[0].frames.length - 1].transform).toBe(`translateY(${LARGE - MEDIUM}px)`);
        await arrive();
        expect(at()).toBe(0);
    });
    it('leaves nothing behind in strict mode', async () => {
        render(<StrictMode>{sheet()}</StrictMode>);
        await flush();
        expect(copies()).toHaveLength(0);
    });
});

describe('a sheet opened from another', () => {
    const two = (top: 'more' | 'about' | null) => <>
        <BottomSheet open={top === 'more'} onClose={vi.fn()} title="More">rows</BottomSheet>
        <BottomSheet open={top === 'about'} onClose={vi.fn()} title="About">text</BottomSheet>
    </>;
    it('covers it, and uncovers it when it closes', async () => {
        const {rerender} = await shown(two('more'));
        rerender(two('about'));
        await flush();
        expect(copies()[0].textContent).toContain('rows');
        expect((copies()[0] as HTMLElement).style.zIndex).toBe('1099');
        await arrive();
        expect(copies()).toHaveLength(0);
        rerender(two('more'));
        await flush();
        expect(copies()[0].textContent).toContain('text');
        expect((copies()[0] as HTMLElement).style.zIndex).toBe('');
        expect(anims.some(a => a.el === dialog())).toBe(false); // as tall as the other: it is there already
    });
});

describe('less motion', () => {
    it('puts everything in place, but the card still follows the finger', async () => {
        calm = true;
        const {rerender} = render(sheet());
        pull(head(), [500, 492, 400], {hold: true});
        expect(at()).toBe(LARGE - MEDIUM - 92);
        touch(head(), 'touchend', 300, 300);
        expect(at()).toBe(0);
        rerender(sheet({open: false}));
        await flush();
        expect(copies()).toHaveLength(0);
        expect(anims).toHaveLength(0);
    });
});
