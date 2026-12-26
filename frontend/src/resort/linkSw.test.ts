import {expect, it, vi} from 'vitest'
import {readProjectFile} from '../testSupport'

const SCOPE = 'https://siterkep.hu/'
const OLD = '<script type="module" src="./assets/main-1.js">', NEW = readProjectFile('index.html')

/** public/link-sw.js as a new service worker runs it, over an app whose saved page is `page` (null: a first visit). */
async function update(page: string | null, open: string[]) {
  const on: Record<string, (e: {waitUntil: (p: Promise<unknown>) => void}) => void> = {}
  const windows = open.map(path => ({url: SCOPE + path, navigate: vi.fn(async () => null)}))
  const saved = {keys: async () => [{url: `${SCOPE}assets/a.js`}, {url: `${SCOPE}index.html?__WB_REVISION__=1`}], match: async () => new Response(page)}
  const self = {
    addEventListener: (type: string, f: typeof on[string]) => { on[type] = f },
    registration: {scope: SCOPE, active: page === null ? null : {}},
    caches: {keys: async () => page === null ? [] : ['skimap-assets', `workbox-precache-v2-${SCOPE}`], open: async () => saved},
    clients: {matchAll: async () => windows, claim: vi.fn(async () => undefined)},
    skipWaiting: vi.fn(async () => undefined),
  }
  new Function('self', readProjectFile('public/link-sw.js'))(self)
  for (const type of ['install', 'activate']) {
    let done: Promise<unknown> = Promise.resolve()
    on[type]({waitUntil: p => { done = p }})
    await done
  }
  return {tookOver: self.skipWaiting.mock.calls.length > 0, claimed: self.clients.claim.mock.calls.length > 0, went: windows.map(w => (w.navigate.mock.calls as unknown[][])[0]?.[0])}
}

it('takes over from an app that does not know the address of a ski area, and opens the area', async () => {
  expect(await update(OLD, ['t/saalbach?fbclid=x', '#12/47/12', 't/Hochkar/']))
    .toEqual({tookOver: true, claimed: true, went: ['/?terep=saalbach&fbclid=x', undefined, '/?terep=Hochkar']})
})
it('leaves the usual update alone otherwise: nobody waits, the app knows the address, or it is the first visit', async () => {
  for (const [page, open] of [[OLD, ['', '?terep=hochkar']], [NEW, ['t/saalbach']], [null, ['t/saalbach']]] as const) {
    expect(await update(page, [...open])).toEqual({tookOver: false, claimed: false, went: open.map(() => undefined)})
  }
})
