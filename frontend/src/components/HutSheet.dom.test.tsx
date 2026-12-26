// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {STRINGS} from '../i18n'
import HutSheet from './HutSheet'

afterEach(cleanup)
const either = (k: keyof typeof STRINGS.en) => (s: string) => s === STRINGS.en[k] || s === STRINGS.hu[k]

it('names the hut, says what it is and leads there', () => {
    const onRouteHere = vi.fn(), onMeetHere = vi.fn()
    render(<HutSheet hut={{at: [47, 12], kind: 'r', name: 'Alm'}} onClose={() => {}} onRouteHere={onRouteHere} onMeetHere={onMeetHere}/>)
    expect(screen.getByRole('heading', {name: 'Alm'})).toBeTruthy()
    expect(screen.getByText(either('hut.r'))).toBeTruthy()
    fireEvent.click(screen.getByText(either('pin.routeHere')))
    fireEvent.click(screen.getByText(either('meet.here')))
    expect(onRouteHere).toHaveBeenCalledTimes(1)
    expect(onMeetHere).toHaveBeenCalledTimes(1)
})

it('is titled by its kind without a name, and offers no meeting without a group', () => {
    render(<HutSheet hut={{at: [47, 12], kind: 't', name: null}} onClose={() => {}} onRouteHere={() => {}}/>)
    expect(screen.getAllByText(either('hut.t'))).toHaveLength(1)
    expect(screen.queryByText(either('meet.here'))).toBeNull()
})
