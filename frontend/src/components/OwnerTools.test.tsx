import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS, type StringKey} from '../i18n'
import {buildLine, OwnerToolsView, pollGuard, type BuildView} from './OwnerTools'
import {readProjectFile} from '../testSupport'

const en = (k: StringKey) => STRINGS.en[k]
const hu = (k: StringKey) => STRINGS.hu[k]
// Local time of these instants, whatever the machine's zone.
const at = (h: number, m: number) => new Date(2026, 11, 11, h, m).toISOString()
const NOW = new Date(2026, 11, 11, 16, 0)
const view = (build: BuildView, support: 'ok' | 'unsupported' | 'install' = 'ok', extra: {on?: boolean; blocked?: boolean; serverOff?: boolean; busy?: boolean} = {}) =>
  renderToStaticMarkup(<LangProvider><OwnerToolsView build={build} support={support} on={extra.on ?? false} blocked={extra.blocked ?? false}
    serverOff={extra.serverOff ?? false} busy={extra.busy ?? false} onRebuild={() => {}} onPush={() => {}} now={NOW}/></LangProvider>)

describe('buildLine', () => {
  it('says what the latest build is doing', () => {
    expect(buildLine({state: 'done', started: at(14, 40), finished: at(14, 47)}, en, NOW)).toBe('Done 14:47')
    expect(buildLine({state: 'running', started: at(15, 2), finished: null}, en, NOW)).toBe('Running since 15:02')
    expect(buildLine({state: 'queued', started: null, finished: null}, en, NOW)).toBe('Waiting to start')
    expect(buildLine({state: 'failed', started: at(14, 40), finished: at(14, 47)}, en, NOW)).toBe('Failed 14:47')
    expect(buildLine({state: 'none', started: null, finished: null}, en, NOW)).toBe('No map updates yet')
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
    expect(h).toContain('Update the map now')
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

describe('the switch while busy', () => {
  const b: BuildView = {state: 'none', started: null, finished: null}
  const disabledSwitch = (h: string) => /role="switch"[^>]*disabled=""|disabled=""[^>]*role="switch"/.test(h)
  it('cannot be toggled again while a change is in progress, on or off', () => {
    expect(disabledSwitch(view(b, 'ok', {on: true, busy: true}))).toBe(true)
    expect(disabledSwitch(view(b, 'ok', {on: false, busy: true}))).toBe(true)
  })
  it('can be switched off when it is on even if the server or browser says no, but not when idle and usable is false and off', () => {
    expect(disabledSwitch(view(b, 'ok', {on: true, blocked: true}))).toBe(false)
    expect(disabledSwitch(view(b, 'ok', {on: false}))).toBe(false)
  })
})

describe('pollGuard', () => {
  it('ignores a poll that started before the last successful start', () => {
    const g = pollGuard()
    const early = g.begin()
    expect(g.stale(early)).toBe(false)
    g.started()
    expect(g.stale(early)).toBe(true)
    expect(g.stale(g.begin())).toBe(false)
  })
})

describe('push-sw.js notificationclick', () => {
  const run = async (list: unknown[], opened: string[]) => {
    const handlers: Record<string, (e: unknown) => void> = {}
    const self = {
      addEventListener: (n: string, f: (e: unknown) => void) => { handlers[n] = f },
      registration: {scope: 'https://siterkep.hu/'},
      clients: {matchAll: async () => list, openWindow: async (u: string) => { opened.push(u) }},
    }
    new Function('self', readProjectFile('public/push-sw.js'))(self)
    let done: Promise<unknown> = Promise.resolve()
    handlers.notificationclick({notification: {close() {}}, waitUntil: (p: Promise<unknown>) => { done = p }})
    await done
  }
  it('opens a new window when navigate() rejects for an uncontrolled client', async () => {
    const opened: string[] = []
    await run([{url: 'https://siterkep.hu/', navigate: () => Promise.reject(new Error('uncontrolled')), focus: async () => {}}], opened)
    expect(opened).toEqual(['https://siterkep.hu/?review=1'])
  })
  it('navigates and focuses an in-scope window, ignoring others', async () => {
    const opened: string[] = [], calls: string[] = []
    const w = {url: 'https://siterkep.hu/#14/1/2', navigate: async (u: string) => { calls.push('nav ' + u); return w }, focus: async () => { calls.push('focus') }}
    await run([{url: 'https://other.example/', navigate: async () => { calls.push('wrong') }}, w], opened)
    expect(calls).toEqual(['nav https://siterkep.hu/?review=1', 'focus'])
    expect(opened).toEqual([])
  })
  it('opens a window when none is open', async () => {
    const opened: string[] = []
    await run([], opened)
    expect(opened).toEqual(['https://siterkep.hu/?review=1'])
  })
})

describe('no token and rebuild', () => {
  it('says there is no GitHub token on the server, apart from an unreachable GitHub', () => {
    expect(buildLine('no_token', en, NOW)).toBe('No GitHub token on the server')
    expect(buildLine('no_token', hu, NOW)).toBe('Nincs GitHub-token a szerveren')
    expect(buildLine('no_token', en, NOW)).not.toBe(buildLine('github_failed', en, NOW))
  })
  it('queues at once after Rebuild is accepted', () => {
    const src = readProjectFile('src/components/OwnerTools.tsx')
    expect(src).toMatch(/setBuild\(\{state: 'queued'/)
    expect(src).toContain("'no_token'")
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
