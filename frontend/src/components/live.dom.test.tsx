// @vitest-environment jsdom
import {act, cleanup, renderHook} from '@testing-library/react'
import type {ReactNode} from 'react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'

const GROUP = 'AAAAAAAAAAAAAAAAAAAAAA'
const net = vi.hoisted(() => ({postPosition: vi.fn(), leaveGroup: vi.fn(), createGroup: vi.fn()}))
vi.mock('../live/client', async orig => ({...await orig<object>(), LIVE_URL: 'https://live.invalid', ...net}))

const geo = {watchPosition: vi.fn(() => 7), clearWatch: vi.fn()}
/** A fresh copy of the app's one session, as after opening the page. */
async function open(invite: string | null = null, suggested: string | null = null) {
    vi.resetModules()
    const {useLive} = await import('./useLive')
    const {LangProvider: Lang} = await import('../i18n') as {LangProvider: typeof LangProvider}
    const toast = vi.fn(), leave = vi.fn(), hash = () => ''
    const hook = renderHook(({name}) => useLive(null, invite, hash, toast, leave, name), {initialProps: {name: suggested}, wrapper: ({children}: {children: ReactNode}) => <Lang>{children}</Lang>})
    return {...hook, toast, leave}
}
beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.stubGlobal('navigator', {language: 'en', geolocation: geo})
    net.postPosition.mockResolvedValue({members: [], meet: null})
    net.leaveGroup.mockResolvedValue(undefined)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const saved = (minutesAgo: number) => localStorage.setItem('skimap-live', JSON.stringify({group: GROUP, name: 'Anna', member: GROUP, at: Date.now() - minutesAgo * 60_000}))

it('asks for the position only after Join, and lets go of it at Stop', async () => {
    const {result, toast, leave, unmount} = await open(GROUP)
    expect(result.current.joining).toBe(GROUP)
    expect(geo.watchPosition).not.toHaveBeenCalled()
    await act(async () => result.current.setJoinName('Bence'))
    await act(async () => result.current.join())
    expect(result.current.joining).toBeNull()
    expect(geo.watchPosition).toHaveBeenCalledTimes(1)
    await act(async () => result.current.stop())
    expect(geo.clearWatch).toHaveBeenCalledWith(7)
    expect(toast).toHaveBeenCalledWith('live.stopped')
    expect(leave).toHaveBeenCalled()
    unmount()
})
it('goes on by itself after a reload, but asks when the last visit was longer ago', async () => {
    saved(1)
    const soon = await open()
    expect(geo.watchPosition).toHaveBeenCalledTimes(1)
    expect(soon.result.current.joining).toBeNull()
    await act(async () => soon.result.current.stop())
    soon.unmount()
    geo.watchPosition.mockClear()
    net.postPosition.mockClear()

    saved(60)
    const later = await open()
    expect(later.result.current.joining).toBe(GROUP)
    expect(later.result.current.resuming).toBe(true)
    expect(geo.watchPosition).not.toHaveBeenCalled()
    expect(net.postPosition).not.toHaveBeenCalled()
    await act(async () => later.result.current.dismissJoin())
    expect(later.result.current.joining).toBeNull()
    expect(localStorage.getItem('skimap-live')).not.toContain('"group"')
})
it('makes no group for a name that shows nothing', async () => {
    const {result} = await open()
    let said: string | null = null
    await act(async () => { said = await result.current.start(' \u200b ') })
    expect(said).toBe('live.badName')
    expect(net.createGroup).not.toHaveBeenCalled()
})
it('joins an invitation under the name of the account, unless another was typed', async () => {
    const {result, rerender} = await open(GROUP)
    expect(result.current.joinName).toBe('')
    rerender({name: 'Anna'})
    expect(result.current.joinName).toBe('Anna')
    await act(async () => result.current.setJoinName('Panni'))
    rerender({name: 'Anna B'})
    expect(result.current.joinName).toBe('Panni')
})
it('goes back to the group of the last visit under the name used in it', async () => {
    saved(60)
    const {result} = await open(null, 'Account name')
    expect(result.current.resuming).toBe(true)
    expect(result.current.joinName).toBe('Anna')
})
