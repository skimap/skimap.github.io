// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {GroupBody} from './GroupSheet'
import {CLEAR_CONFIRM_MS} from '../live/clearConfirm'

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const noop = () => {};
const show = () => {
    const onStop = vi.fn();
    render(<GroupBody lang="en" status="sharing" name="Ann" members={[]} me="me" starting={false} error={null} onName={noop} onStart={noop} onInvite={noop} onStop={onStop} onFly={noop}/>);
    return onStop;
};

it('Stop asks first, across the row, and stops with the second tap', () => {
    const onStop = show();
    const stop = screen.getByRole('button', {name: 'Stop sharing'});
    stop.focus();
    fireEvent.click(stop);
    expect(onStop).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', {name: 'Invite friends'})).toBeNull();
    const sure = screen.getByRole('button', {name: 'Stop sharing your location?'});
    expect(document.activeElement).toBe(sure); // a keyboard goes on from the same button
    fireEvent.click(sure);
    expect(onStop).toHaveBeenCalledTimes(1);
});
it('goes back to Invite and Stop by itself', () => {
    const onStop = show();
    fireEvent.click(screen.getByRole('button', {name: 'Stop sharing'}));
    act(() => { vi.advanceTimersByTime(CLEAR_CONFIRM_MS); });
    expect(screen.getByRole('button', {name: 'Invite friends'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: 'Stop sharing'}));
    expect(onStop).not.toHaveBeenCalled();
});
