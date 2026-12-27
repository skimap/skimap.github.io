// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {forgetAll} from '../ui/sheetMemory'
import BottomSheet from './BottomSheet'

afterEach(() => { cleanup(); forgetAll(); });

const sheet = (over: {small?: boolean; shrink?: string} = {}) => (
    <BottomSheet open onClose={vi.fn()} title="Route" size="resizable" memory="route" footer={<button>Start below</button>} shrink={over.shrink}
                 small={over.small === false ? undefined : {text: '18 min', action: <button>Start</button>}}>steps</BottomSheet>
);

describe('BottomSheet with a small size', () => {
    it('opens at medium until it is told to shrink', () => {
        render(sheet());
        expect(screen.getByText('steps')).toBeTruthy();
        expect(screen.queryByRole('button', {name: 'Start'})).toBeNull();
    });
    it('shrinks to one line with its action, still named and focused as the sheet it is', () => {
        const {rerender} = render(sheet());
        rerender(sheet({shrink: 'a'}));
        expect(screen.getByRole('dialog', {name: 'Route'})).toBeTruthy();
        expect(screen.getByRole('button', {name: 'Start'})).toBeTruthy();
        expect(screen.queryByText('steps')).toBeNull();
        expect(screen.queryByText('Start below')).toBeNull();
    });
    it('comes up with a tap on the line, and stays up until the next thing to shrink for', () => {
        const {rerender} = render(sheet({shrink: 'a'}));
        fireEvent.click(screen.getByRole('button', {name: '18 min'}));
        expect(screen.getByText('steps')).toBeTruthy();
        rerender(sheet({shrink: 'a'}));
        expect(screen.getByText('steps')).toBeTruthy();
        rerender(sheet({shrink: 'b'}));
        expect(screen.queryByText('steps')).toBeNull();
    });
    it('shows its body when there is no line to show', () => {
        const {rerender} = render(sheet({shrink: 'a'}));
        rerender(sheet({shrink: 'a', small: false}));
        expect(screen.getByText('steps')).toBeTruthy();
    });
});
