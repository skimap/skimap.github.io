import {afterEach, describe, expect, it, vi} from 'vitest'
import {readDayLink} from './dayLink'

describe('readDayLink', () => {
  it('reads the address a day notification opens', () => {
    expect(readDayLink('?day=ab_1')).toEqual({kind: 'day', id: 'ab_1'})
    expect(readDayLink('?days=1')).toEqual({kind: 'days'})
    expect(readDayLink('?review=1')).toBeNull()
    expect(readDayLink('?day=')).toBeNull()
  })
  it('reads the address a post gives to people who may add a day', () => {
    expect(readDayLink('?add=1')).toEqual({kind: 'add'})
    expect(readDayLink('?add=1&fbclid=abc')).toEqual({kind: 'add'}) // Facebook adds its own mark
    expect(readDayLink('?add=shared')).toEqual({kind: 'add', shared: true}) // public/share-sw.js opens it
    expect(readDayLink('?add=0')).toBeNull()
    expect(readDayLink('?day=x&add=1')).toEqual({kind: 'day', id: 'x'})
  })
})

describe('findDay', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules() })
  const find = async (answer: () => Promise<Response>, id = 'a') => {
    vi.stubEnv('VITE_DAY_URL', 'https://day.example')
    vi.stubGlobal('fetch', vi.fn(answer))
    vi.resetModules()
    return (await import('./dayLink')).findDay(id, 't', 'en')
  }
  const list = async () => new Response(JSON.stringify({uploads: [
    {id: 'a', added: '2026-12-20', date: '2025-02-14', resort: 'Kaprun'}, {id: 'b', added: '2026-12-21', resort: null}]}))

  it('shows the day with the label the list uses', async () => {
    expect(await find(list)).toEqual({kind: 'show', id: 'a', label: '14 February 2025 · Kaprun'})
    expect(await find(list, 'b')).toEqual({kind: 'show', id: 'b', label: 'Added 21 December 2026'})
  })
  it('says a day that is not among the person\'s days is gone', async () => {
    expect(await find(list, 'deleted')).toEqual({kind: 'gone'})
  })
  it('asks for a sign-in when the session ended', async () => {
    expect(await find(async () => new Response('{}', {status: 401}))).toEqual({kind: 'signIn'})
  })
  it('leaves the list to say what went wrong otherwise', async () => {
    expect(await find(async () => { throw new TypeError('offline') })).toEqual({kind: 'list'})
  })
})
