import {afterEach, describe, expect, it, vi} from 'vitest'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules() })

async function load(url = 'https://day.example') {
  vi.stubEnv('VITE_DAY_URL', url)
  vi.resetModules()
  return import('./owner')
}
const reply = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), {status})
const stub = (fn: () => Promise<Response>) => { const f = vi.fn(fn); vi.stubGlobal('fetch', f); return f }

describe('checkOwner', () => {
  it('asks once per token: 200 is an owner with a count, then no more requests', async () => {
    const o = await load()
    const f = stub(async () => reply(200, {reported: [{}], names: [{}], recent: []}))
    expect(await o.checkOwner('t1')).toBe('owner')
    expect(await o.checkOwner('t1')).toBe('owner')
    expect(f).toHaveBeenCalledTimes(1)
    expect(o.ownerOf('t1')).toBe(true)
    expect(o.reportedCount('t1')).toBe(2)
    expect(o.ownerOf('other')).toBe(false)
  })
  it('403 is not an owner, and stays settled', async () => {
    const o = await load()
    const f = stub(async () => reply(403, {error: 'forbidden'}))
    expect(await o.checkOwner('t1')).toBe('not_owner')
    expect(await o.checkOwner('t1', undefined, true)).toBe('not_owner')
    expect(f).toHaveBeenCalledTimes(1)
    expect(o.ownerOf('t1')).toBe(false)
  })
  it('offline or a server error is not owner for now and is asked again', async () => {
    const o = await load()
    const f = stub(async () => { throw new TypeError('offline') })
    expect(await o.checkOwner('t1')).toBe('unknown')
    expect(o.ownerOf('t1')).toBe(false)
    f.mockImplementation(async () => reply(200, {reported: [], recent: []}))
    expect(await o.checkOwner('t1')).toBe('owner')
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('401 says the session is gone', async () => {
    const o = await load()
    stub(async () => reply(401, {error: 'sign_in'}))
    expect(await o.checkOwner('t1')).toBe('signed_out')
  })
  it('never calls when not signed in or when day is disabled', async () => {
    const o = await load()
    const f = stub(async () => reply(200, {reported: [], recent: []}))
    expect(await o.checkOwner(null)).toBe('skipped')
    expect(await o.checkOwner('t1', false)).toBe('skipped')
    const off = await load('')
    expect(await off.checkOwner('t1')).toBe('skipped')
    expect(f).not.toHaveBeenCalled()
  })
  it('refresh asks an owner again and keeps the last count when that fails', async () => {
    const o = await load()
    const f = stub(async () => reply(200, {reported: [{}], recent: []}))
    await o.checkOwner('t1')
    f.mockImplementation(async () => reply(200, {reported: [{}, {}, {}], recent: []}))
    expect(await o.checkOwner('t1', undefined, true)).toBe('owner')
    expect(o.reportedCount('t1')).toBe(3)
    f.mockImplementation(async () => { throw new TypeError('offline') })
    expect(await o.checkOwner('t1', undefined, true)).toBe('owner')
    expect(o.reportedCount('t1')).toBe(3)
    o.noteReported('t1', 2)
    expect(o.reportedCount('t1')).toBe(2)
  })
})

describe('reviewStep', () => {
  it('waits until the owner answer is known, then opens for an owner and drops for anyone else', async () => {
    const o = await load()
    expect(o.reviewStep({owner: false, answered: false})).toBe('wait')
    expect(o.reviewStep({owner: true, answered: true})).toBe('open')
    expect(o.reviewStep({owner: false, answered: true})).toBe('drop')
  })
  it('answeredOwner is true once the server said owner or not, for that token only', async () => {
    const o = await load()
    stub(async () => reply(403, {error: 'forbidden'}))
    expect(o.ownerAnswered('t1')).toBe(false)
    await o.checkOwner('t1')
    expect(o.ownerAnswered('t1')).toBe(true)
    expect(o.ownerAnswered('t2')).toBe(false)
    expect(o.ownerAnswered(null)).toBe(false)
  })
})
