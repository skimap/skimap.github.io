// @vitest-environment jsdom
import {act, cleanup, render, screen} from '@testing-library/react'
import {StrictMode, type ReactNode} from 'react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import Modal from './Modal'
import Popover from './Popover'
import SidePanel from './SidePanel'
import {Grown, useGrowing} from './Growing'

vi.mock('../components/useBackClose', () => ({useBackClose: vi.fn()}));

// jsdom lays nothing out: sizes come from here, and the browser's animations are played by hand.
interface Anim { el: HTMLElement; frames: Record<string, string>[]; currentTime: number; onfinish: (() => void) | null; cancel: () => void; dead: boolean }
let anims: Anim[] = [], calm = false, tall = 300;
const sizes = ['offsetHeight', 'offsetWidth'] as const, real = sizes.map(n => Object.getOwnPropertyDescriptor(HTMLElement.prototype, n)!);
beforeEach(() => {
    calm = false; anims = []; tall = 300;
    vi.stubGlobal('matchMedia', (q: string) => ({matches: q.includes('reduced-motion') && calm}));
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {configurable: true, get() { return tall; }});
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {configurable: true, get() { return 420; }});
    Element.prototype.animate = function (this: HTMLElement, frames: unknown) {
        const a: Anim = {el: this, frames: frames as Record<string, string>[], currentTime: 0, onfinish: null, dead: false, cancel: () => { a.dead = true; }};
        anims.push(a);
        return a as unknown as Animation;
    };
});
const flush = () => act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
const live = () => anims.filter(a => !a.dead);
const finish = () => act(() => live().forEach(a => { a.dead = true; a.onfinish?.(); }));
const first = (a: Anim) => a.frames[0], last = (a: Anim) => a.frames[a.frames.length - 1];
const pictures = () => document.querySelectorAll('.sheet-left');
afterEach(async () => {
    cleanup();
    await flush();
    finish();
    vi.unstubAllGlobals();
    sizes.forEach((n, i) => Object.defineProperty(HTMLElement.prototype, n, real[i]));
    delete (Element.prototype as {animate?: unknown}).animate;
});
const strict = (node: ReactNode) => <StrictMode>{node}</StrictMode>;
const noop = () => {};

const panel = (open: boolean, side: 'left' | 'right' = 'left') => strict(<SidePanel open={open} side={side} title="Route" onClose={noop}>x</SidePanel>);
it('slides a panel in from its side and out again as a picture that is no window any more', async () => {
    const {rerender} = render(panel(true));
    await flush();
    expect(live()).toHaveLength(1);
    expect([first(live()[0]).transform, last(live()[0]).transform]).toEqual(['translateX(-450px)', 'translateX(0px)']);
    finish();
    rerender(panel(false));
    await flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(pictures()).toHaveLength(1);
    expect([first(live()[0]).transform, last(live()[0]).transform]).toEqual(['translateX(0px)', 'translateX(-450px)']);
    finish();
    expect(pictures()).toHaveLength(0);
});
it('turns round where it is seen when it is opened again on its way out', async () => {
    const {rerender} = render(panel(true, 'right'));
    await flush();
    finish();
    rerender(panel(false, 'right'));
    await flush();
    live()[0].currentTime = 120;
    rerender(panel(true, 'right'));
    await flush();
    expect(pictures()).toHaveLength(0);
    expect(live()).toHaveLength(1);
    const x = parseFloat(first(live()[0]).transform.slice('translateX('.length));
    expect(x).toBeGreaterThan(20);
    expect(x).toBeLessThan(440);
});
it('grows a small window out of its button and dims the map behind a big one', async () => {
    const anchor = {left: 500, right: 540, top: 8, bottom: 52} as DOMRect;
    const {unmount} = render(strict(<Popover open anchor={anchor} onClose={noop} title="Friends">x</Popover>));
    await flush();
    expect(screen.getByRole('dialog').style.transformOrigin).toBe('20px 0px');
    expect(first(live()[0])).toEqual({transform: 'translateY(-8px) scale(0.86)', opacity: '0'});
    finish();
    unmount();
    await flush();
    anims = [];
    render(strict(<Modal open onClose={noop} title="Account" testId="m">x</Modal>));
    await flush();
    const of = (id: string) => live().find(a => a.el === screen.getByTestId(id))!;
    expect(first(of('m-scrim'))).toEqual({opacity: '0'});
    expect(first(of('m')).transform).toBe('translateY(18px) scale(0.95)');
});
it('brings the content of another tab in, and not that of the first one', async () => {
    const tabs = [{id: 'a', label: 'A'}, {id: 'b', label: 'B'}];
    const window = (tab: string) => strict(<Modal open onClose={noop} title="Account" testId="m" tabs={tabs} activeTab={tab}>{tab}</Modal>);
    const {rerender} = render(window('a'));
    await flush();
    expect(live()).toHaveLength(2);
    finish();
    rerender(window('b'));
    await flush();
    expect(live().some(a => a.el.textContent === 'b' && first(a).transform === 'translateY(8px)')).toBe(true);
});
it('is in place at once with less motion', async () => {
    calm = true;
    const {rerender} = render(panel(true));
    rerender(panel(false));
    await flush();
    expect([anims.length, pictures().length]).toEqual([0, 0]);
});

function Key({what}: {what: string | null}) {
    const card = useGrowing(what);
    return <div ref={card.box} data-testid="card"><p>head</p>{what && <Grown key={what} card={card}>{what}</Grown>}</div>;
}
it('grows a card to its new content while the last one fades', async () => {
    const {rerender} = render(strict(<Key what="slopes"/>)), card = screen.getByTestId('card');
    expect(anims).toHaveLength(0);
    tall = 120;
    rerender(strict(<Key what="sun"/>));
    const grows = live().find(a => a.el === card)!;
    expect([first(grows).height, last(grows).height]).toEqual(['300px', '120px']);
    expect(pictures()[0].textContent).toBe('slopes');
    expect(card.hasAttribute('data-folding')).toBe(true);
    grows.currentTime = 60;
    tall = 50;
    rerender(strict(<Key what={null}/>));
    const h = parseFloat(first(live().find(a => a.el === card)!).height);
    expect(h).toBeGreaterThan(125);
    expect(h).toBeLessThan(295);
    expect([...pictures()].map(p => p.textContent)).toEqual(['sun']);
    finish();
    expect([pictures().length, card.textContent, card.hasAttribute('data-folding'), (card.children[0] as HTMLElement).style.width]).toEqual([0, 'head', false, '']);
});
