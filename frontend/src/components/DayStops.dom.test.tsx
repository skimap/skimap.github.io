// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import type {DayStop} from '../day/client'
import {useDayStops} from '../day/stops'
import {LangProvider} from '../i18n'

const net = vi.hoisted(() => ({dayStops: vi.fn(), correctStop: vi.fn()}))
vi.mock('../day/client', async orig => ({...await orig<object>(), ...net}))
import DayStops from './DayStops'

const T = Date.UTC(2026, 11, 20, 9) / 1000
const lift: DayStop = {kind: 'lift', s: 420, at: T, p: [47.2, 12.7]}
const hut: DayStop = {kind: 'hut', s: 900, at: T + 6120, p: [47.21, 12.71], name: 'Alm'}
const asLift: DayStop = {...hut, kind: 'lift', was: 'hut'}
const ok = (...stops: DayStop[]) => ({ok: true, data: {stops}})
const onStop = vi.fn()
function Card({id}: {id: string}) {
    const got = useDayStops(id, 't')
    return got.stops === null ? <p>none</p> : <DayStops key={id} {...got} stops={got.stops} onStop={onStop}/>
}
const show = (id = 'a') => <LangProvider><Card id={id}/></LangProvider>
const row = (name: RegExp) => screen.getByRole('button', {name})
const chip = (name: string) => screen.getByRole('button', {name, pressed: undefined})
const line = () => row(/^Stops/).textContent!.replace(/\u00a0/g, ' ')
async function opened(...stops: DayStop[]) {
    net.dayStops.mockResolvedValue(ok(...stops))
    const page = render(show())
    await waitFor(() => expect((row(/^Stops/) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(row(/^Stops/))
    return page
}
beforeEach(() => { vi.stubGlobal('navigator', {language: 'en'}) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })

it('lists each stop with its time, and shows the place of the chosen one', async () => {
    const {unmount} = await opened(lift, hut)
    expect(screen.getAllByRole('listitem').map(l => l.textContent!.replace(/\u00a0/g, ' '))).toEqual(['10:00Lift wait7 min', '11:42Alm15 min'])
    expect(onStop).not.toHaveBeenCalled()
    fireEvent.click(row(/^11:42/))
    expect(onStop.mock.lastCall).toEqual([[47.21, 12.71]])
    expect(chip('Hut').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(row(/^10:00/))
    expect(onStop.mock.lastCall).toEqual([[47.2, 12.7]])
    fireEvent.click(row(/^Stops/))
    expect(onStop.mock.lastCall).toEqual([null])
    fireEvent.click(row(/^Stops/))
    expect(onStop.mock.lastCall).toEqual([[47.2, 12.7]])
    unmount()
    expect(onStop.mock.lastCall).toEqual([null])
})
it('corrects a stop at once and takes it back', async () => {
    await opened(lift, hut)
    fireEvent.click(row(/^11:42/))
    let answer = (_: unknown) => {}
    net.correctStop.mockReturnValueOnce(new Promise(done => { answer = done }))
    fireEvent.click(chip('Lift wait'))
    expect(net.correctStop).toHaveBeenLastCalledWith('a', T + 6120, 'lift', 't')
    expect(line()).toBe('StopsLift queues 22 min')
    fireEvent.click(chip('Toilets')) // one at a time
    expect(net.correctStop).toHaveBeenCalledOnce()
    await act(async () => answer(ok(lift, asLift)))
    expect(row(/^11:42/).textContent).toContain('Corrected')
    net.correctStop.mockResolvedValueOnce(ok(lift, hut))
    await act(async () => { fireEvent.click(screen.getByText('Back to the estimate')) })
    expect(net.correctStop).toHaveBeenLastCalledWith('a', T + 6120, null, 't')
    expect(line()).toBe('StopsLift queues 7 min · huts 15 min')
    expect(screen.queryByText('Back to the estimate')).toBeNull()
})
it('puts the old kind back when the server does not answer', async () => {
    await opened(lift, hut)
    fireEvent.click(row(/^11:42/))
    net.correctStop.mockResolvedValueOnce({ok: false, status: 'offline'})
    await act(async () => { fireEvent.click(chip('Other stop')) })
    expect(screen.getByRole('alert').textContent).toContain('could not be changed')
    expect(line()).toBe('StopsLift queues 7 min · huts 15 min')
    fireEvent.click(row(/^10:00/))
    expect(screen.queryByRole('alert')).toBeNull()
})
it('leaves the stops of another day alone when a late answer comes', async () => {
    const {rerender} = await opened(hut)
    fireEvent.click(row(/^11:42/))
    let answer = (_: unknown) => {}
    net.correctStop.mockReturnValueOnce(new Promise(done => { answer = done }))
    fireEvent.click(chip('Lift wait'))
    net.dayStops.mockResolvedValue(ok(lift))
    rerender(show('b'))
    await waitFor(() => expect(line()).toBe('StopsLift queues 7 min'))
    await act(async () => answer(ok(asLift)))
    expect(line()).toBe('StopsLift queues 7 min')
})
it('has no times and nothing to choose with an older day server', async () => {
    await opened({kind: 'lift', s: 420}, {kind: 'hut', s: 900, name: 'Alm'})
    expect(screen.getAllByRole('listitem').map(l => l.textContent!.replace(/\u00a0/g, ' '))).toEqual(['Lift wait7 min', 'Alm15 min'])
    expect(screen.getAllByRole('button')).toHaveLength(1)
})
