// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {LangProvider, STRINGS} from '../i18n'
import Tour from './Tour'

const hu = STRINGS.hu;
const parts = {routes: true, live: true, day: true};
const card = () => screen.getByTestId('tour-card');
const press = (name: string) => fireEvent.click(screen.getByRole('button', {name}));

/** The page behind the tour: jsdom lays nothing out, so each button gets its box here. */
function page(ids: Record<string, [number, number, number, number]>) {
    for (const [id, [x, y, w, h]] of Object.entries(ids)) {
        const el = document.createElement('div');
        el.dataset.testid = id;
        if (id === 'search') el.setAttribute('role', 'search');
        el.getBoundingClientRect = () => new DOMRect(x, y, w, h);
        document.body.append(el);
    }
}

beforeEach(() => {
    vi.stubGlobal('DOMRect', class { constructor(public x: number, public y: number, public width: number, public height: number) {}
        get left() { return this.x } get top() { return this.y } get right() { return this.x + this.width } get bottom() { return this.y + this.height } });
    page({search: [8, 8, 307, 54], legend: [8, 632, 170, 44], 'bottom-route': [0, 684, 94, 56], 'toolbar-group': [0, 0, 0, 0], 'bottom-group': [188, 684, 94, 56]});
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

describe('Tour', () => {
    it('begins with what the map is, and goes through every step', () => {
        const onEnd = vi.fn();
        render(<Tour intro parts={parts} wide={false} onEnd={onEnd} onSignIn={() => {}}/>);
        expect(card().dataset.step).toBe('intro');
        expect(screen.queryByTestId('tour-spot')).toBeNull();
        press(hu['tour.start']);
        const seen = [card().dataset.step];
        while (screen.queryByRole('button', {name: hu['tour.next']})) { press(hu['tour.next']); seen.push(card().dataset.step); }
        expect(seen).toEqual(['search', 'colours', 'route', 'friends', 'offline', 'day']);
        expect(onEnd).not.toHaveBeenCalled();
        press(hu['tour.done']);
        expect(onEnd).toHaveBeenCalledTimes(1);
    });
    it('lights up what the step is about, the button that is on the screen', () => {
        render(<Tour intro={false} parts={parts} wide={false} onEnd={() => {}}/>);
        expect(screen.getByTestId('tour-spot').style.top).toBe('4px');
        for (let i = 0; i < 3; i++) press(hu['tour.next']);
        expect(card().dataset.step).toBe('friends');
        expect(screen.getByTestId('tour-spot').style.left).toBe('184px');
    });
    it('still says its text when the thing is not on the screen', () => {
        render(<Tour intro={false} parts={parts} wide={false} onEnd={() => {}}/>);
        for (let i = 0; i < 4; i++) press(hu['tour.next']);
        expect(card().dataset.step).toBe('offline');
        expect(screen.queryByTestId('tour-spot')).toBeNull();
        expect(card().textContent).toContain(hu['tour.offlineText']);
    });
    it('is skipped from the first card and from any step, and with Esc or Back', async () => {
        const onEnd = vi.fn();
        const {unmount} = render(<Tour intro parts={parts} wide={false} onEnd={onEnd}/>);
        press(hu['tour.skip']);
        press(hu['tour.start']);
        press(hu['tour.skip']);
        fireEvent.keyDown(window, {key: 'Escape'});
        expect(onEnd).toHaveBeenCalledTimes(3);
        await act(async () => { window.history.back(); await new Promise(r => setTimeout(r, 50)); });
        expect(onEnd).toHaveBeenCalledTimes(4);
        unmount();
    });
    it('offers the sign-in on the first card and the last, and not to somebody signed in', () => {
        const onSignIn = vi.fn();
        const {unmount} = render(<Tour intro parts={parts} wide={false} onEnd={() => {}} onSignIn={onSignIn}/>);
        fireEvent.click(screen.getByTestId('tour-sign-in'));
        press(hu['tour.start']);
        expect(screen.queryByTestId('tour-sign-in')).toBeNull();
        for (let i = 0; i < 5; i++) press(hu['tour.next']);
        fireEvent.click(screen.getByTestId('tour-sign-in'));
        expect(onSignIn).toHaveBeenCalledTimes(2);
        unmount();
        render(<Tour intro parts={parts} wide={false} onEnd={() => {}}/>);
        expect(screen.queryByTestId('tour-sign-in')).toBeNull();
    });
    it('changes the language from the first card, with the other language named in its own words', () => {
        localStorage.clear();
        vi.stubGlobal('navigator', {language: 'de-AT'});
        render(<LangProvider><Tour intro parts={parts} wide={false} onEnd={() => {}}/></LangProvider>);
        expect(card().textContent).toContain(STRINGS.en['tour.welcome']);
        press('Magyar');
        expect(card().textContent).toContain(hu['tour.welcome']);
        expect(localStorage.getItem('skimap.lang')).toBe('hu');
        press('English');
        expect(card().textContent).toContain(STRINGS.en['tour.welcome']);
        press(STRINGS.en['tour.start']);
        expect(screen.queryByTestId('tour-language')).toBeNull();
        localStorage.clear();
    });
    it('keeps the keyboard inside', () => {
        render(<Tour intro parts={parts} wide={false} onEnd={() => {}}/>);
        expect(document.activeElement).toBe(card());
        screen.getByRole('button', {name: hu['tour.start']}).focus();
        press(hu['tour.start']);
        expect(card().contains(document.activeElement)).toBe(true);
    });
});
