import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {FULL} from '../map/manifest.test'
import type {Manifest} from '../map/manifest'
import {createUndo, dateTime, MapBuildView, undoError, versionTime, type UndoState, type UndoStep} from './MapBuild'

const PREVIOUS = '20261221-0217-abcd123'
const BUILT = new Date(2026, 11, 22, 3, 25).toISOString()
const MAP: Manifest = {...FULL, version: '20261222-0217-beef123', built: BUILT, previous: PREVIOUS}
const view = (manifest: Manifest, p: {step?: UndoStep; sent?: boolean; problem?: Parameters<typeof MapBuildView>[0]['problem']} = {}) =>
  renderToStaticMarkup(<LangProvider><MapBuildView manifest={manifest} step={p.step ?? 'idle'} sent={p.sent ?? false}
    problem={p.problem ?? null} onAsk={() => {}} onCancel={() => {}} onConfirm={() => {}}/></LangProvider>)

describe('versionTime', () => {
  it("reads a version's UTC stamp", () => {
    expect(versionTime(PREVIOUS)?.toISOString()).toBe('2026-12-21T02:17:00.000Z')
    expect(versionTime('v1')).toBeNull()
  })
})

describe('MapBuildView', () => {
  it('says when the map is from and offers the previous one', () => {
    const h = view(MAP)
    expect(h).toContain(`Map from ${dateTime(new Date(BUILT), 'en')}`)
    expect(h).toContain('Back to the previous map')
    expect(h).not.toContain('Automatic updates are paused')
  })
  it('has no button without a previous map', () => {
    const h = view({...MAP, previous: undefined})
    expect(h).toContain('Map from ')
    expect(h).not.toContain('<button')
  })
  it('names the time of the map it goes back to before doing it', () => {
    const h = view(MAP, {step: 'confirm'})
    expect(h).toContain(dateTime(versionTime(PREVIOUS)!, 'en'))
    expect(h).toContain('Put it back')
    expect(h).toContain('Cancel')
    expect(h).not.toContain('>Back to the previous map<')
  })
  it('cannot be pressed twice while it is being sent', () => {
    expect(view(MAP, {step: 'busy'})).toMatch(/disabled=""[^>]*data-testid="map-undo-yes"|data-testid="map-undo-yes"[^>]*disabled=""/)
  })
  it('says it is coming and takes the button away once sent', () => {
    const h = view(MAP, {sent: true})
    expect(h).toContain('The previous map comes back in a few minutes.')
    expect(h).not.toContain('<button')
  })
  it('says why automatic updates are paused', () => {
    expect(view({...MAP, paused: '2026-12-22T09:00:00Z'})).toContain(
      'Automatic updates are paused, because the map was put back. The owner starts them again with “Update the map now” in Account.')
  })
  it('shows each error', () => {
    const error = (status: number | 'offline', code?: string) => view(MAP, {problem: undoError({status, code})})
    expect(error(409, 'already_running')).toContain('A map update is running. Try again when it is done.')
    expect(error(503, 'no_token')).toContain('No GitHub token on the server')
    expect(error(502, 'github_failed')).toContain('Could not reach GitHub')
    expect(error('offline')).toContain('That did not work. Try again.')
    expect(error(500, 'constructor')).toContain('That did not work. Try again.')
  })
})

describe('confirming', () => {
  const NEWER: Manifest = {...MAP, version: '20261223-0217-cafe123', previous: MAP.version}
  const page = (load: () => Promise<Manifest>, answer: {ok: true; data: undefined} | {ok: false; status: number; code: string} = {ok: true, data: undefined}) => {
    const send = vi.fn(async (_from: string) => answer)
    const onSent = vi.fn()
    let state: UndoState | undefined
    const undo = createUndo(MAP, {load, send, onSent, onState: s => { state = s }})
    return {undo, send, onSent, state: () => state!}
  }
  it('sends the version read again when the confirmation opened, and says it was sent', async () => {
    const p = page(async () => NEWER)
    p.undo.ask()
    await vi.waitFor(() => expect(p.state().map.version).toBe(NEWER.version))
    await p.undo.confirm()
    expect(p.send.mock.calls).toEqual([[NEWER.version]])
    expect(p.onSent).toHaveBeenCalledWith(NEWER.version)
    expect(p.state().step).toBe('idle')
  })
  it('does not send a version that the read still under way replaces: it asks again', async () => {
    let arrive = (_: Manifest) => {}
    const p = page(() => new Promise<Manifest>(r => { arrive = r }))
    p.undo.ask()
    const confirmed = p.undo.confirm() // pressed before the answer is in
    expect(p.state().step).toBe('busy')
    arrive(NEWER)
    await confirmed
    expect(p.send).not.toHaveBeenCalled()
    expect(p.onSent).not.toHaveBeenCalled()
    expect(p.state()).toEqual({map: NEWER, step: 'confirm', problem: null})
  })
  it('waits 5 s for a read that stalls, then sends the version on screen', async () => {
    vi.useFakeTimers()
    try {
      const p = page(() => new Promise<Manifest>(() => {}))
      p.undo.ask()
      const confirmed = p.undo.confirm()
      await vi.advanceTimersByTimeAsync(4999)
      expect(p.send).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      await confirmed
      expect(p.send.mock.calls).toEqual([[MAP.version]])
      expect(p.state().step).toBe('idle')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
  it('drops a read that answers after the wait: the sent version stays on screen', async () => {
    vi.useFakeTimers()
    try {
      const p = page(() => new Promise(done => { setTimeout(() => done({...MAP, version: '20261223-0400-bbbbbbb'}), 6000) }))
      p.undo.ask()
      const confirmed = p.undo.confirm()
      await vi.advanceTimersByTimeAsync(5000)
      await confirmed
      await vi.advanceTimersByTimeAsync(2000)
      expect(p.send.mock.calls).toEqual([[MAP.version]])
      expect(p.state().map).toBe(MAP)
    } finally {
      vi.useRealTimers()
    }
  })
  it('keeps the map it has when it cannot be read again', async () => {
    const p = page(async () => { throw new Error('offline') })
    p.undo.ask()
    await p.undo.confirm()
    expect(p.send.mock.calls).toEqual([[MAP.version]])
  })
  it('says why when the server refuses, and does not call it sent', async () => {
    const p = page(async () => MAP, {ok: false, status: 409, code: 'already_running'})
    p.undo.ask()
    await p.undo.confirm()
    expect(p.onSent).not.toHaveBeenCalled()
    expect(p.state()).toEqual({map: MAP, step: 'idle', problem: 'studio.map.busy'})
    p.undo.ask()
    expect(p.state().problem).toBeNull()
  })
})
