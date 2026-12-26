import {beforeEach, describe, expect, it, vi} from 'vitest'
import {readProjectFile} from '../testSupport'
import {takeShared} from './shared'

/** A cache store that lives as long as one test, shared by the worker and the page, as in a browser. */
function fakeCaches() {
  const all = new Map<string, Map<string, Response>>()
  return {
    all,
    async open(name: string) {
      if (!all.has(name)) all.set(name, new Map())
      const held = all.get(name)!
      return {
        put: async (url: URL | string, res: Response) => { held.set(String(url), res) },
        keys: async () => [...held.keys()],
        match: async (url: string) => held.get(url)?.clone(),
      }
    },
    delete: async (name: string) => all.delete(name),
  }
}

let store: ReturnType<typeof fakeCaches>
beforeEach(() => { store = fakeCaches(); vi.stubGlobal('caches', store) })

/** public/share-sw.js as the service worker runs it: what it answers to a request, or null when it leaves it alone. */
async function ask(url: string, init: RequestInit): Promise<Response | null> {
  let listener: (e: unknown) => void = () => {}
  const self = {caches: store, registration: {scope: 'https://site.example/'}, addEventListener: (_: string, l: typeof listener) => { listener = l }}
  new Function('self', readProjectFile('public/share-sw.js'))(self)
  let answer: Promise<Response> | null = null
  listener({request: new Request(url, init), respondWith: (r: Promise<Response>) => { answer = r }})
  return answer
}
const share = (...files: File[]) => {
  const body = new FormData()
  files.forEach(f => body.append('recordings', f))
  return ask('https://site.example/share-day', {method: 'POST', body})
}

describe('Android\'s Share menu', () => {
  it('the files wait on the phone, and the app opens where it takes them', async () => {
    const res = await share(new File(['<gpx>1</gpx>'], 'Síelés 1.gpx'), new File(['two'], '2.fit'))
    expect(res!.status).toBe(303)
    expect(res!.headers.get('location')).toBe('https://site.example/?add=shared')
    const files = await takeShared()
    expect(files.map(f => f.name)).toEqual(['Síelés 1.gpx', '2.fit'])
    expect(files[0].lastModified).toBe(0) // a form does not carry it
    expect(await files[0].text()).toBe('<gpx>1</gpx>')
  })
  it('are offered once', async () => {
    await share(new File(['x'], 'a.gpx'))
    expect(await takeShared()).toHaveLength(1)
    expect(await takeShared()).toEqual([])
  })
  it('a new share takes the place of one nobody opened', async () => {
    await share(new File(['x'], 'a.gpx'), new File(['x'], 'b.gpx'))
    await share(new File(['x'], 'c.gpx'))
    expect((await takeShared()).map(f => f.name)).toEqual(['c.gpx'])
  })
  it('text without a file, or a broken form, still opens the app', async () => {
    const body = new FormData()
    body.append('recordings', 'just text')
    expect((await ask('https://site.example/share-day', {method: 'POST', body}))!.status).toBe(303)
    expect((await ask('https://site.example/share-day', {method: 'POST', body: 'not a form'}))!.status).toBe(303)
    expect(await takeShared()).toEqual([])
  })
  it('every other request goes its own way', async () => {
    expect(await ask('https://site.example/share-day', {method: 'GET'})).toBeNull()
    expect(await ask('https://site.example/', {method: 'POST'})).toBeNull()
    expect(await ask('https://other.example/share-day', {method: 'POST'})).toBeNull()
  })
  it('the manifest, the worker and the page agree on the names', () => {
    const config = readProjectFile('vite.config.ts')
    expect(config).toContain("action: './share-day'")
    expect(config).toContain("name: 'recordings'")
    const accept = /accept: \[([^\]]+)\]/.exec(config)![1]
    expect(accept).not.toMatch(/'\./) // a file extension can break the installed app on Android
  })
})
