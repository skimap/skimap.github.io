// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react'
import {StrictMode, useState} from 'react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {Fold} from '../ui/Fold'
import {Segmented} from '../ui/Segmented'
import {SwitchRow} from '../ui/SwitchRow'
import StatusLine, {type StatusItem} from './StatusLine'

// jsdom lays nothing out: places come from here, and the browser's animations are played by hand.
interface Anim { el: HTMLElement; frames: Record<string, string>[]; ms: number; currentTime: number; onfinish: (() => void) | null; cancel: () => void; dead: boolean }
let anims: Anim[] = [], calm = false, width = 300, tall = 200;
const props = ['offsetHeight', 'offsetWidth', 'offsetLeft', 'offsetTop', 'offsetParent'] as const;
const real = props.map(n => [n, Object.getOwnPropertyDescriptor(HTMLElement.prototype, n)!] as const);
const say = (name: string, get: (el: HTMLElement) => unknown) => Object.defineProperty(HTMLElement.prototype, name, {configurable: true, get(this: HTMLElement) { return get(this); }});
const radios = (el: HTMLElement) => el.getAttribute('role') === 'radio' ? [...el.parentElement!.children].indexOf(el) : 0;

beforeEach(() => {
    calm = false; anims = []; width = 300; tall = 200;
    vi.stubGlobal('matchMedia', (q: string) => ({matches: q.includes('reduced-motion') && calm}));
    say('offsetHeight', el => el.dataset.testid === 'fold' ? tall : 44);
    say('offsetWidth', el => el.getAttribute('role') === 'radio' ? width / 3 : width);
    say('offsetLeft', el => radios(el) * width / 3);
    say('offsetTop', () => 0);
    say('offsetParent', el => el.isConnected ? el.parentElement : null);
    Element.prototype.animate = function (this: HTMLElement, frames: unknown, o: unknown) {
        const a: Anim = {el: this, frames: frames as Record<string, string>[], ms: (o as {duration: number}).duration, currentTime: 0, onfinish: null, dead: false, cancel: () => { a.dead = true; }};
        anims.push(a);
        return a as unknown as Animation;
    };
});
afterEach(async () => {
    cleanup();
    await flush();
    vi.unstubAllGlobals();
    for (const [name, d] of real) Object.defineProperty(HTMLElement.prototype, name, d);
    delete (Element.prototype as {animate?: unknown}).animate;
});
const flush = () => act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
const finish = async () => { const now = anims.filter(a => !a.dead); act(() => now.forEach(a => { a.dead = true; a.onfinish?.(); })); await flush(); };
const live = () => anims.filter(a => !a.dead);
const first = (a: Anim) => a.frames[0], last = (a: Anim) => a.frames[a.frames.length - 1];
const px = (s: string) => parseFloat(/translate(?:Y)?\((.*?)px/.exec(s)?.[1] ?? '0');

describe('a choice', () => {
    function Three() {
        const [v, set] = useState('a');
        return <Segmented label="x" value={v} onChange={set} options={['a', 'b', 'c'].map(value => ({value, label: value}))}/>;
    }
    const pick = (i: number) => fireEvent.click(screen.getAllByRole('radio')[i]);
    it('has one mark, which slides from the last choice to the new one', () => {
        render(<StrictMode><Three/></StrictMode>);
        expect(anims).toHaveLength(0);
        pick(2);
        const marks = document.querySelectorAll('[data-mark]');
        expect(marks).toHaveLength(1);
        expect(screen.getAllByRole('radio')[2].contains(marks[0])).toBe(true);
        expect(live()).toHaveLength(1);
        expect(live()[0].el).toBe(marks[0]);
        expect(px(first(live()[0]).transform)).toBe(-200);
        expect(px(last(live()[0]).transform)).toBe(0);
    });
    it('goes on from where it is seen when another one is chosen on the way', () => {
        render(<Three/>);
        pick(2);
        anims[0].currentTime = anims[0].ms / 8;
        const seen = px(anims[0].frames[Math.round(anims[0].frames.length / 8)].transform);
        pick(1);
        expect(live()).toHaveLength(1);
        expect(px(first(live()[0]).transform)).toBeCloseTo(seen + 100, -2);
    });
    it('is in place at once with less motion, and when the row got another width', () => {
        render(<Three/>);
        calm = true;
        pick(1);
        calm = false;
        width = 390;
        pick(2);
        expect(anims).toHaveLength(0);
    });
});

it('a switch moves its knob without another layout', () => {
    const {container, rerender} = render(<SwitchRow label="x" checked={false} onChange={() => {}}/>);
    const knob = () => container.querySelector('.knob')!;
    const el = knob();
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    rerender(<SwitchRow label="x" checked onChange={() => {}}/>);
    expect(knob()).toBe(el);
    expect(container.querySelector('.knob-track')!.className).not.toMatch(/justify/);
});

describe('a list', () => {
    const list = (open: boolean) => <StrictMode><Fold open={open} testId="fold"><p>row</p></Fold></StrictMode>;
    it('is there at once when it comes open, and unfolds when it is opened', () => {
        const {rerender} = render(list(false));
        expect(screen.queryByText('row')).toBeNull();
        rerender(list(true));
        expect(screen.getByText('row')).toBeTruthy();
        expect(live()).toHaveLength(1);
        expect([first(live()[0]).height, last(live()[0]).height]).toEqual(['0px', '200px']);
        cleanup();
        anims = [];
        render(list(true));
        expect(anims).toHaveLength(0);
    });
    it('keeps its rows on the way back, out of use, and is gone then', async () => {
        const {rerender} = render(list(true));
        rerender(list(false));
        expect(screen.getByTestId('fold').hasAttribute('inert')).toBe(true);
        expect([first(live()[0]).height, last(live()[0]).height]).toEqual(['200px', '0px']);
        await finish();
        expect(screen.queryByText('row')).toBeNull();
    });
    it('turns round on the way', () => {
        const {rerender} = render(list(false));
        rerender(list(true));
        anims[anims.length - 1].currentTime = 100;
        rerender(list(false));
        const h = parseFloat(first(live()[0]).height);
        expect(h).toBeGreaterThan(20);
        expect(h).toBeLessThan(200);
        expect(screen.getByTestId('fold').hasAttribute('inert')).toBe(true);
        rerender(list(true));
        expect(live()).toHaveLength(1);
        expect(screen.getByTestId('fold').hasAttribute('inert')).toBe(false);
    });
    it('moves only as far as the screen shows', () => {
        tall = 5000;
        const {rerender} = render(list(false));
        rerender(list(true));
        expect(last(live()[0]).height).toBe(`${window.innerHeight}px`);
    });
    it('is gone or there at once with less motion', () => {
        calm = true;
        const {rerender} = render(list(true));
        rerender(list(false));
        expect(screen.queryByText('row')).toBeNull();
        rerender(list(true));
        expect(screen.getByText('row')).toBeTruthy();
        expect(anims).toHaveLength(0);
    });
});

describe('a message', () => {
    const line = (item: StatusItem | null, text = item?.kind) => <StrictMode><div data-testid="row"><StatusLine item={item}><span>{text}</span></StatusLine></div></StrictMode>;
    const toast: StatusItem = {kind: 'toast', key: 'area.showing'}, resort: StatusItem = {kind: 'resort'}, offline: StatusItem = {kind: 'offline'};
    const now = () => screen.queryByTestId('status-line');
    const of = (el: Element | null) => live().find(a => a.el === el)!;
    const pictures = () => [...document.querySelectorAll('.sheet-left')];
    const show = async (item: StatusItem | null, first?: StatusItem | null) => {
        const r = render(line(first ?? null));
        await flush();
        await finish();
        anims = [];
        r.rerender(line(item));
        await flush();
        return r;
    };
    it('drops in from the top', async () => {
        await show(toast);
        const a = of(now());
        expect(px(first(a).transform)).toBeLessThan(-20);
        expect(first(a).opacity).toBe('0');
        expect(px(last(a).transform)).toBe(0);
    });
    it('leaves the same way, as a picture without a use', async () => {
        await show(null, toast);
        expect(now()).toBeNull();
        expect(pictures()).toHaveLength(1);
        expect(pictures()[0].hasAttribute('inert')).toBe(true);
        expect(px(last(of(pictures()[0])).transform)).toBeLessThan(-20);
        await finish();
        expect(pictures()).toHaveLength(0);
    });
    it('comes over the line that is there and uncovers it again', async () => {
        const r = await show(toast, resort);
        expect(px(first(of(now())).transform)).toBeLessThan(-20);
        expect(last(of(pictures()[0])).transform).toBeUndefined();
        await finish();
        anims = [];
        r.rerender(line(resort));
        await flush();
        expect(first(of(now())).transform).toBeUndefined();
        expect(px(last(of(pictures()[0])).transform)).toBeLessThan(-20);
    });
    it('one line fades into another, and the same line stays', async () => {
        const r = await show(offline, resort);
        expect(first(of(now()))).toEqual({opacity: '0'});
        expect(last(of(pictures()[0]))).toEqual({opacity: '0'});
        await finish();
        anims = [];
        r.rerender(line(offline, 'offline'));
        await flush();
        expect(anims).toHaveLength(0);
    });
    it('changes at once with less motion', async () => {
        calm = true;
        await show(null, toast);
        expect(pictures()).toHaveLength(0);
        expect(anims).toHaveLength(0);
    });
});
