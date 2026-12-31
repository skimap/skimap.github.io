import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS, type StringKey} from '../i18n'
import OwnerTools, {afterStart, buildLine, OwnerToolsView, polled, pollGuard, type BuildRow, type BuildView} from './OwnerTools'
import {readProjectFile} from '../testSupport'

const en = (k: StringKey) => STRINGS.en[k]
const hu = (k: StringKey) => STRINGS.hu[k]
// Local time of these instants, whatever the machine's zone.
const at = (h: number, m: number) => new Date(2026, 11, 11, h, m).toISOString()
const NOW = new Date(2026, 11, 11, 16, 0)
const view = (build: BuildView, support: 'ok' | 'unsupported' | 'install' = 'ok', extra: {on?: boolean; blocked?: boolean; serverOff?: boolean; busy?: boolean; paused?: boolean; refused?: boolean; unknown?: boolean; offFailed?: boolean} = {}) =>
  renderToStaticMarkup(<LangProvider><OwnerToolsView build={build} support={support} on={extra.on ?? false} blocked={extra.blocked ?? false}
    serverOff={extra.serverOff ?? false} busy={extra.busy ?? false} paused={extra.paused} refused={extra.refused} unknown={extra.unknown} offFailed={extra.offFailed} onRebuild={() => {}} onPush={() => {}} now={NOW}/></LangProvider>)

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
    expect(view(b)).toContain('Notify me of new uploads, suggested names and map problems')
    expect(view(b, 'install')).toContain('Add siterkep.hu to your Home Screen first')
    expect(view(b, 'unsupported')).toContain('Not available in this browser')
    expect(view(b, 'ok', {blocked: true})).toContain('Notifications are blocked for this site')
    expect(view(b, 'ok', {serverOff: true})).toContain(en('owner.pushServerOff'))
  })
  it('says when automatic updates are paused and that the button starts them again', () => {
    const b: BuildView = {state: 'done', started: null, finished: at(14, 47)}
    const line = 'Automatic updates are paused. This button starts them again.'
    expect(view(b, 'ok', {paused: true})).toContain(line)
    expect(view(b)).not.toContain(line)
  })
  it('says why a refused start did nothing, unless the build row already does', () => {
    const line = 'A map update is running. Try again when it is done.'
    expect(view({state: 'done', started: null, finished: at(14, 47)}, 'ok', {refused: true})).toContain(line)
    expect(view({state: 'running', started: at(15, 2), finished: null}, 'ok', {refused: true})).not.toContain(line)
  })
  it('does not offer the switch where it cannot work', () => {
    const b: BuildView = {state: 'none', started: null, finished: null}
    expect(view(b, 'install')).toMatch(/role="switch"[^>]*disabled=""|disabled=""[^>]*role="switch"/)
  })
})

describe('the switch while busy', () => {
  const b: BuildView = {state: 'none', started: null, finished: null}
  const disabledSwitch = (h: string) => /role="switch"[^>]*disabled=""|disabled=""[^>]*role="switch"/.test(h)
  it('is disabled while the server has not said what it is', () => {
    expect(disabledSwitch(view(b, 'ok', {unknown: true}))).toBe(true)
  })
  it('says a failed turn-off, also where notifications are blocked', () => {
    expect(view(b, 'ok', {on: true, offFailed: true, blocked: true})).toContain('Could not turn it off. Try again.')
  })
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
    handlers.notificationclick({notification: {tag: 'day-upload', close() {}}, waitUntil: (p: Promise<unknown>) => { done = p }})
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
})

describe('copy and files', () => {
  it('has Hungarian for every owner string', () => {
    for (const k of Object.keys(STRINGS.en).filter(k => k.startsWith('owner.')) as StringKey[]) expect(STRINGS.hu[k], k).toBeTruthy()
    expect(STRINGS.hu['owner.push']).toBe('Értesíts az új feltöltésekről, a javasolt nevekről és a térkép hibáiról')
  })
  it('SkiMap opens the reports for ?review=1 and keeps the hash', () => {
    const s = readProjectFile('src/components/SkiMap.tsx')
    expect(s).toContain('review')
    expect(s).toContain('replaceState')
  })
})

/** public/push-sw.js run as the service worker would, with a fake `self` and `fetch`. */
function worker(opts: {dayUrl?: string; answer?: () => Promise<Response>; lang?: string; endpoint?: string | null} = {}) {
  const on: Record<string, (e: unknown) => void> = {}
  const shown: [string, {tag: string}][] = []
  const opened: string[] = []
  const endpoint = opts.endpoint === undefined ? 'https://fcm.googleapis.com/x' : opts.endpoint
  const self = {
    SKIMAP_DAY_URL: opts.dayUrl ?? 'https://day.example/day',
    navigator: {language: opts.lang ?? 'en-GB'},
    registration: {
      scope: 'https://site.example/',
      pushManager: {getSubscription: async () => endpoint ? {endpoint} : null},
      showNotification: async (title: string, o: {tag: string}) => { shown.push([title, o]) },
    },
    clients: {matchAll: async () => [], openWindow: async (url: string) => { opened.push(url) }},
    addEventListener: (type: string, fn: (e: unknown) => void) => { on[type] = fn },
  }
  const fetchSpy = vi.fn((_url: string, _init: RequestInit) => (opts.answer ?? (async () => new Response('{"kinds":[]}')))())
  new Function('self', 'fetch', readProjectFile('public/push-sw.js'))(self, fetchSpy)
  const fire = async (type: string, event: object) => {
    let done: Promise<unknown> = Promise.resolve()
    on[type]({...event, waitUntil: (p: Promise<unknown>) => { done = p }})
    await done
  }
  return {shown, opened, fetchSpy,
    push: () => fire('push', {}),
    click: (tag: string) => fire('notificationclick', {notification: {tag, close: () => {}}})}
}
const kinds = (...k: string[]) => async () => new Response(JSON.stringify({kinds: k}))
const titles = (w: ReturnType<typeof worker>) => w.shown.map(([title, o]) => [title, o.tag])
const UPLOAD = ['siterkep.hu: someone added a day. Tap to review.', 'day-upload']

describe('the service worker on a push', () => {
  it('asks the day server what it was about, with its own endpoint and a time limit', async () => {
    const w = worker({answer: kinds('map_old')})
    await w.push()
    const [url, init] = w.fetchSpy.mock.calls[0]
    expect(url).toBe('https://day.example/day/push/why')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({endpoint: 'https://fcm.googleapis.com/x'})
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(titles(w)).toEqual([['siterkep.hu: the map has not been updated for more than a day.', 'map-state']])
  })
  it('has every text in both languages', async () => {
    const all = kinds('upload', 'map_failed', 'map_ok')
    const e = worker({answer: all})
    await e.push()
    expect(titles(e)).toEqual([UPLOAD,
      ['siterkep.hu: the last map update failed. The old map stays up.', 'map-state'],
      ['siterkep.hu: the map updates again.', 'map-state']])
    const h = worker({answer: kinds('map_old', 'map_failed', 'map_ok', 'upload'), lang: 'hu-HU'})
    await h.push()
    expect(h.shown.map(x => x[0])).toEqual([
      'siterkep.hu: a térkép több mint egy napja nem frissült.',
      'siterkep.hu: a legutóbbi térképfrissítés nem sikerült. A régi térkép marad fent.',
      'siterkep.hu: a térkép újra frissül.',
      'siterkep.hu: valaki hozzáadott egy napot. Koppints az ellenőrzéshez.'])
  })
  it('says that a name was suggested, and a tap opens the reports', async () => {
    const w = worker({answer: kinds('name')})
    await w.push()
    expect(titles(w)).toEqual([['siterkep.hu: someone suggested a name for a ski area. Tap to review.', 'day-name']])
    await w.click('day-name')
    expect(w.opened[0]).toContain('?review=1')
  })
  it('shows one notification per kind, the newest map news last', async () => {
    const w = worker({answer: kinds('map_old', 'map_ok', 'upload', 'upload', 'map_old')})
    await w.push()
    expect(w.shown.map(x => x[1].tag)).toEqual(['map-state', 'day-upload', 'map-state'])
    expect(w.shown[2][0]).toContain('more than a day')
  })
  it.each([
    ['the request fails', {answer: async () => { throw new TypeError('offline') }}],
    ['the server refuses', {answer: async () => new Response('{"error":"too_many_requests"}', {status: 429})}],
    ['the day server is not updated yet', {answer: async () => new Response('{"error":"not_found"}', {status: 404})}],
    ['the answer is not JSON', {answer: async () => new Response('<html>')}],
    ['the answer has no list', {answer: async () => new Response('{}')}],
    ['there is no subscription', {endpoint: null}],
    ['there is no day server', {dayUrl: ''}],
  ])('shows the general text, never an owner\'s, when %s', async (_, opts) => {
    const w = worker(opts)
    await w.push()
    expect(titles(w)).toEqual([['siterkep.hu: there is news on the map.', 'map-news']])
  })
  it.each([
    ['nothing is waiting', kinds(), 'en-GB', 'siterkep.hu: there is news on the map.'],
    ['nothing is waiting, in Hungarian', kinds(), 'hu', 'siterkep.hu: újdonság van a térképen.'],
    ['nothing is waiting, on a German phone', kinds(), 'de-AT', 'siterkep.hu: there is news on the map.'],
    ['the kind is unknown', kinds('toString'), 'en-GB', 'siterkep.hu: there is news on the map.'],
  ])('shows a neutral notice that opens the map when %s', async (_, answer, lang, text) => {
    const w = worker({answer, lang})
    await w.push()
    expect(titles(w)).toEqual([[text, 'map-news']])
    await w.click(w.shown[0][1].tag)
    expect(w.opened).toEqual(['https://site.example/'])
  })
  it('leaves a warning in place when a later push finds nothing', async () => {
    const answers = [kinds('map_failed'), kinds()]
    const w = worker({answer: () => answers.shift()!()})
    await w.push()
    await w.push()
    // A notification replaces only one with its own tag.
    const onScreen = new Map(w.shown.map(([title, o]) => [o.tag, title]))
    expect(onScreen.get('map-state')).toBe('siterkep.hu: the last map update failed. The old map stays up.')
    await w.click('map-news')
    expect(w.opened).toEqual(['https://site.example/'])
  })
  it('sends nothing without a day server', async () => {
    const w = worker({dayUrl: ''})
    await w.push()
    expect(w.fetchSpy).not.toHaveBeenCalled()
  })
  it('opens the reports from an upload notice and the map from a map notice', async () => {
    const w = worker()
    await w.click('day-upload')
    await w.click('map-state')
    expect(w.opened).toEqual(['https://site.example/?review=1', 'https://site.example/'])
  })
  it('gets the day server address from a file the build writes, imported first', () => {
    const config = readProjectFile('vite.config.ts')
    expect(config).toContain("importScripts: ['push-config.js', 'push-sw.js', 'share-sw.js', 'link-sw.js']")
    expect(config).toContain('self.SKIMAP_DAY_URL = ')
  })
})

describe('the service worker and a person\'s own days', () => {
  it('names the day or the days, in both languages', async () => {
    const e = worker({answer: kinds('day:ab_1', 'days')})
    await e.push()
    expect(titles(e)).toEqual([
      ['siterkep.hu: your ski day is on the map. Tap to open it.', 'my-day:ab_1'],
      ['siterkep.hu: your ski days are on the map.', 'my-days']])
    const h = worker({answer: kinds('day:ab_1', 'days'), lang: 'hu'})
    await h.push()
    expect(h.shown.map(x => x[0])).toEqual([
      'siterkep.hu: a síelős napod a térképen van. Koppints a megnyitáshoz.',
      'siterkep.hu: a síelős napjaid a térképen vannak.'])
  })
  it('shows every waiting note, each opening its own page', async () => {
    const w = worker({answer: kinds('upload', 'day:a', 'days', 'day:b')})
    await w.push()
    for (const [, o] of w.shown) await w.click(o.tag)
    expect(w.opened).toEqual(['https://site.example/?review=1', 'https://site.example/?day=a',
      'https://site.example/?days=1', 'https://site.example/?day=b'])
  })
  it.each(['day', 'day:'])('does not take %s for a note it knows', async kind => {
    const w = worker({answer: kinds(kind)})
    await w.push()
    expect(w.shown.map(x => x[1].tag)).toEqual(['map-news'])
  })
})

describe('a start and the build row', () => {
  const done: BuildView = {state: 'done', started: null, finished: at(14, 47)}
  /** The row as the component keeps it, and a poll that finds `found`. */
  const row = (found: BuildView = done) => {
    const r = {now: {build: done, refused: false} as BuildRow,
      set: (f: (s: BuildRow) => BuildRow) => { r.now = f(r.now) },
      load: async () => { r.set(() => polled(found)) }}
    return r
  }
  it('says a refused start is refused after asking again, until the next poll', async () => {
    const r = row()
    await afterStart({ok: false, status: 409, code: 'already_running'}, r.load, r.set)
    expect(r.now).toEqual({build: done, refused: true})
    await r.load() // the running build or undo has ended meanwhile
    expect(r.now.refused).toBe(false)
  })
  it('shows other failures on the row itself', async () => {
    for (const [status, code, shown] of [[503, 'no_token', 'no_token'], [502, 'github_failed', 'github_failed']] as const) {
      const r = row()
      await afterStart({ok: false, status, code}, r.load, r.set)
      expect(r.now).toEqual({build: shown, refused: false})
    }
  })
  it('remembers for the page that a successful start ended the pause, so reopening Account does not say it again', async () => {
    const account = () => renderToStaticMarkup(<LangProvider><OwnerTools token="t" paused/></LangProvider>)
    const line = 'Automatic updates are paused. This button starts them again.'
    const refused = row()
    await afterStart({ok: false, status: 409}, refused.load, refused.set)
    expect(account()).toContain(line)
    const r = row()
    await afterStart({ok: true, data: {}}, r.load, r.set)
    expect(r.now.build).toEqual({state: 'queued', started: null, finished: null})
    expect(account()).not.toContain(line)
  })
})
