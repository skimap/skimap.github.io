import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS, type StringKey} from '../i18n'
import {buildLine, OwnerToolsView, type BuildView} from './OwnerTools'
import {readProjectFile} from '../testSupport'

const en = (k: StringKey) => STRINGS.en[k]
const hu = (k: StringKey) => STRINGS.hu[k]
// Local time of these instants, whatever the machine's zone.
const at = (h: number, m: number) => new Date(2026, 11, 11, h, m).toISOString()
const NOW = new Date(2026, 11, 11, 16, 0)
const view = (build: BuildView, support: 'ok' | 'unsupported' | 'install' = 'ok', extra: {on?: boolean; blocked?: boolean; serverOff?: boolean} = {}) =>
  renderToStaticMarkup(<LangProvider><OwnerToolsView build={build} support={support} on={extra.on ?? false} blocked={extra.blocked ?? false}
    serverOff={extra.serverOff ?? false} busy={false} onRebuild={() => {}} onPush={() => {}} now={NOW}/></LangProvider>)

describe('buildLine', () => {
  it('says what the latest build is doing', () => {
    expect(buildLine({state: 'done', started: at(14, 40), finished: at(14, 47)}, en, NOW)).toBe('Done 14:47')
    expect(buildLine({state: 'running', started: at(15, 2), finished: null}, en, NOW)).toBe('Running since 15:02')
    expect(buildLine({state: 'queued', started: null, finished: null}, en, NOW)).toBe('Waiting to start')
    expect(buildLine({state: 'failed', started: at(14, 40), finished: at(14, 47)}, en, NOW)).toBe('Failed 14:47')
    expect(buildLine({state: 'none', started: null, finished: null}, en, NOW)).toBe('No builds yet')
    expect(buildLine('github_failed', en, NOW)).toBe('Could not reach GitHub')
  })
  it('speaks Hungarian too', () => {
    expect(buildLine({state: 'done', started: null, finished: at(14, 47)}, hu, NOW)).toBe('Kész 14:47')
    expect(buildLine('github_failed', hu, NOW)).toBe('A GitHub nem érhető el')
  })
})

describe('OwnerToolsView', () => {
  it('shows the build row and a Rebuild button', () => {
    const h = view({state: 'done', started: null, finished: at(14, 47)})
    expect(h).toContain('data-testid="owner-build"')
    expect(h).toContain('Done 14:47')
    expect(h).toContain('Rebuild the map now')
    expect(h).not.toMatch(/data-testid="owner-rebuild"[^>]*disabled/)
  })
  it('disables Rebuild while queued or running', () => {
    for (const state of ['queued', 'running'] as const)
      expect(view({state, started: at(15, 2), finished: null})).toMatch(/disabled=""[^>]*data-testid="owner-rebuild"|data-testid="owner-rebuild"[^>]*disabled=""/)
  })
  it('keeps Rebuild usable when GitHub could not be reached', () => {
    const h = view('github_failed')
    expect(h).toContain('Could not reach GitHub')
    expect(h).not.toMatch(/disabled=""[^>]*data-testid="owner-rebuild"|data-testid="owner-rebuild"[^>]*disabled=""/)
  })
  it('has the notification switch, with its hints', () => {
    const b: BuildView = {state: 'none', started: null, finished: null}
    expect(view(b)).toContain('Notify me of new uploads')
    expect(view(b, 'install')).toContain('Add siterkep.hu to your Home Screen first')
    expect(view(b, 'unsupported')).toContain('Not available in this browser')
    expect(view(b, 'ok', {blocked: true})).toContain('Notifications are blocked for this site')
    expect(view(b, 'ok', {serverOff: true})).toContain(en('owner.pushServerOff'))
  })
  it('does not offer the switch where it cannot work', () => {
    const b: BuildView = {state: 'none', started: null, finished: null}
    expect(view(b, 'install')).toMatch(/role="switch"[^>]*disabled=""|disabled=""[^>]*role="switch"/)
  })
})

describe('copy and files', () => {
  it('has Hungarian for every owner string', () => {
    for (const k of Object.keys(STRINGS.en).filter(k => k.startsWith('owner.')) as StringKey[]) expect(STRINGS.hu[k], k).toBeTruthy()
    expect(STRINGS.hu['owner.push']).toBe('Értesíts az új feltöltésekről')
  })
  it('loads push-sw.js into the generated service worker', () => {
    expect(readProjectFile('vite.config.ts')).toContain("importScripts: ['push-sw.js']")
  })
  it('push-sw.js shows both notices and opens the review on click', () => {
    const sw = readProjectFile('public/push-sw.js')
    expect(sw).toContain("addEventListener('push'")
    expect(sw).toContain('showNotification')
    expect(sw).toContain('siterkep.hu: someone added a day. Tap to review.')
    expect(sw).toContain('siterkep.hu: valaki hozzáadott egy napot. Koppints az ellenőrzéshez.')
    expect(sw).toContain("addEventListener('notificationclick'")
    expect(sw).toContain('./?review=1')
  })
  it('SkiMap opens the reports for ?review=1 and keeps the hash', () => {
    const s = readProjectFile('src/components/SkiMap.tsx')
    expect(s).toContain('review')
    expect(s).toContain('replaceState')
  })
})
