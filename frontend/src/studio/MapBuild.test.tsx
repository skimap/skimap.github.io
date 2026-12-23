import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {FULL} from '../map/manifest.test'
import type {Manifest} from '../map/manifest'
import {dateTime, MapBuildView, undoError, versionTime, type UndoStep} from './MapBuild'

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
