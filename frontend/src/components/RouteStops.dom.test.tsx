// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import RouteStops, {type StopRow} from './RouteStops'

afterEach(cleanup);
const stop = (name: string, pause = 0): StopRow => ({name, time: '12:13', leaves: pause ? '12:58' : null, pause, done: false});
const show = (stops: StopRow[]) => {
    const on = {onSwap: vi.fn(), onPause: vi.fn(), onRemoveStop: vi.fn(), onRemoveAvoided: vi.fn()};
    render(<RouteStops lang="en" stops={stops} avoided={[]} {...on}/>);
    return on;
};

describe('the break at a stop', () => {
    it('is one of six, and a choice closes them', () => {
        const {onPause} = show([stop('Lift'), stop('Alm', 45)]);
        const button = screen.getByRole('button', {name: 'Break at Alm: 45 min break'});
        expect(button.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(button);
        const group = within(screen.getByRole('group', {name: 'Break at Alm'}));
        expect(group.getAllByRole('button').map(b => b.textContent)).toEqual(['No break', '15 min', '30 min', '45 min', '60 min', '90 min']);
        expect(group.getByRole('button', {pressed: true}).textContent).toBe('45 min');
        fireEvent.click(group.getByRole('button', {name: '30 min'}));
        expect(onPause).toHaveBeenCalledWith(1, 30);
        expect(button.getAttribute('aria-expanded')).toBe('false');
    });
    it('is chosen for one stop at a time, and not for the wrong one after a change of the list', () => {
        const {onSwap} = show([stop('Lift'), stop('Alm')]);
        fireEvent.click(screen.getByRole('button', {name: 'Break at Lift'}));
        fireEvent.click(screen.getByRole('button', {name: 'Break at Alm'}));
        expect(screen.getAllByRole('button', {expanded: true})).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', {name: 'Move Alm up'}));
        expect(onSwap).toHaveBeenCalledWith(0);
        expect(screen.queryAllByRole('button', {expanded: true})).toHaveLength(0);
    });
});
