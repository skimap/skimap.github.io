import {beforeEach, describe, expect, it, vi} from 'vitest'
import type {Member} from './client'
import {LiveSession, type SessionDeps} from './session'

const G = 'g'.repeat(22)
const mem = (id: string): Member => ({id, name: id, lat: 1, lon: 2, acc: 3, age: 0})

function setup(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  let t = 0
  const timers = new Map<number, {fn: () => void; at: number}>()
  let nextId = 1
  const post = vi.fn(async (..._a: unknown[]): Promise<Member[] | 'offline' | 'ended' | 'busy' | 'full'> => [mem('a')])
  const leave = vi.fn(async () => {})
  const deps: SessionDeps = {
    post: post as unknown as SessionDeps['post'], leave,
    now: () => t,
    setTimer: (fn, ms) => { const id = nextId++; timers.set(id, {fn, at: t + ms}); return id },
    clearTimer: h => { timers.delete(h as number) },
    storage: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => { store.set(k, v) },
      removeItem: k => { store.delete(k) },
    },
  }
  const advance = async (ms: number) => {
    const end = t + ms
    for (;;) {
      const due = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      timers.delete(due[0]); t = due[1].at; due[1].fn()
      await Promise.resolve(); await Promise.resolve()
    }
    t = end
  }
  const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }
  return {deps, post, leave, store, timers, advance, flush, session: new LiveSession(deps)}
}

describe('LiveSession', () => {
  let s: ReturnType<typeof setup>
  beforeEach(() => { s = setup() })

  it('start posts at once with null coordinates, then every 15 s', async () => {
    s.session.start(G, 'Ági')
    expect(s.post).toHaveBeenCalledTimes(1)
    expect(s.post.mock.calls[0][1]).toMatchObject({name: 'Ági', lat: null, lon: null, acc: null})
    await s.advance(14999); expect(s.post).toHaveBeenCalledTimes(1)
    await s.advance(1); expect(s.post).toHaveBeenCalledTimes(2)
    await s.advance(15000); expect(s.post).toHaveBeenCalledTimes(3)
  })

  it('first fix posts at once, later fixes wait for the timer', async () => {
    s.session.start(G, 'A'); await s.flush()
    s.session.setFix(47, 19, 5)
    expect(s.post).toHaveBeenCalledTimes(2)
    expect(s.post.mock.calls[1][1]).toMatchObject({lat: 47, lon: 19, acc: 5})
    s.session.setFix(47.1, 19.1, 5)
    expect(s.post).toHaveBeenCalledTimes(2)
    await s.advance(15000)
    expect(s.post.mock.calls[2][1]).toMatchObject({lat: 47.1})
  })

  it('hidden stops posting, visible posts at once', async () => {
    s.session.start(G, 'A'); await s.flush()
    s.session.setVisible(false)
    await s.advance(60000); expect(s.post).toHaveBeenCalledTimes(1)
    s.session.setFix(1, 2, 3); expect(s.post).toHaveBeenCalledTimes(1)
    s.session.setVisible(true); expect(s.post).toHaveBeenCalledTimes(2)
    await s.advance(15000); expect(s.post).toHaveBeenCalledTimes(3)
  })

  it('offline keeps the timer and recovers', async () => {
    s.post.mockResolvedValueOnce('offline')
    s.session.start(G, 'A'); await s.flush()
    expect(s.session.state.status).toBe('offline')
    await s.advance(15000); await s.flush()
    expect(s.session.state.status).toBe('sharing')
    expect(s.session.state.members).toEqual([mem('a')])
  })

  it('busy keeps sharing quietly and retries', async () => {
    s.session.start(G, 'A'); await s.flush()
    s.post.mockResolvedValueOnce('busy')
    await s.advance(15000); await s.flush()
    expect(s.session.state.status).toBe('sharing')
    await s.advance(15000); expect(s.post).toHaveBeenCalledTimes(3)
  })

  it('busy on the first fix retries once after 5 s, then resumes the 15 s cadence', async () => {
    s.session.start(G, 'A'); await s.flush()
    await s.advance(1000)
    s.post.mockResolvedValueOnce('busy')
    s.session.setFix(47, 19, 5); await s.flush()
    expect(s.post).toHaveBeenCalledTimes(2)
    await s.advance(4999); expect(s.post).toHaveBeenCalledTimes(2)
    await s.advance(1); expect(s.post).toHaveBeenCalledTimes(3)
    expect(s.post.mock.calls[2][1]).toMatchObject({lat: 47, lon: 19})
    await s.advance(14999); expect(s.post).toHaveBeenCalledTimes(3)
    await s.advance(1); expect(s.post).toHaveBeenCalledTimes(4)
    expect(s.timers.size).toBe(1)
  })

  it('repeated busy replies never stack retries', async () => {
    s.post.mockResolvedValue('busy')
    s.session.start(G, 'A'); await s.flush()
    expect(s.timers.size).toBe(1)
    await s.advance(5000); await s.flush()
    expect(s.post).toHaveBeenCalledTimes(2)
    expect(s.timers.size).toBe(1)
  })

  it('start in a new group leaves the old one first', async () => {
    s.session.start(G, 'A'); await s.flush()
    const member = s.session.state.member
    s.session.start('h'.repeat(22), 'A')
    expect(s.leave).toHaveBeenCalledWith(G, member)
    expect(s.post.mock.calls[s.post.mock.calls.length - 1][0]).toBe('h'.repeat(22))
  })

  it('keeps the last fix across stop, so the next fix is not a first fix', async () => {
    s.session.start(G, 'A'); s.session.setFix(47, 19, 5); await s.flush()
    s.session.stop()
    s.session.start(G, 'A'); await s.flush()
    expect(s.post.mock.calls[s.post.mock.calls.length - 1][1]).toMatchObject({lat: 47, lon: 19})
    const n = s.post.mock.calls.length
    s.session.setFix(47.1, 19.1, 5)
    expect(s.post).toHaveBeenCalledTimes(n)
  })

  it('ended stops the timer and clears the persisted group', async () => {
    s.post.mockResolvedValueOnce('ended')
    s.session.start(G, 'A'); await s.flush()
    expect(s.session.state).toMatchObject({status: 'ended', group: null, members: []})
    expect(JSON.parse(s.store.get('skimap-live')!).group).toBeUndefined()
    await s.advance(60000); expect(s.post).toHaveBeenCalledTimes(1)
  })

  it('full stops sharing and clears the group', async () => {
    s.post.mockResolvedValueOnce('full')
    s.session.start(G, 'A'); await s.flush()
    expect(s.session.state).toMatchObject({status: 'full', group: null})
    await s.advance(60000); expect(s.post).toHaveBeenCalledTimes(1)
  })

  it('stop while a post is in flight leaves again once it settles', async () => {
    let release: (m: Member[]) => void = () => {}
    s.post.mockImplementationOnce(() => new Promise(r => { release = r as typeof release }))
    s.session.start(G, 'A')
    s.session.stop()
    expect(s.leave).toHaveBeenCalledTimes(1)
    release([mem('a')]); await s.flush()
    expect(s.leave).toHaveBeenCalledTimes(2)
    expect(s.leave).toHaveBeenLastCalledWith(G, s.session.state.member)
    expect(s.session.state.status).toBe('idle')
  })

  it('stop with no post in flight leaves once', async () => {
    s.session.start(G, 'A'); await s.flush()
    s.session.stop(); await s.flush()
    expect(s.leave).toHaveBeenCalledTimes(1)
  })

  it('joining the same group again before the late post settles does not leave it', async () => {
    let release: (m: Member[]) => void = () => {}
    s.post.mockImplementationOnce(() => new Promise(r => { release = r as typeof release }))
    s.session.start(G, 'A'); s.session.stop(); s.session.start(G, 'A')
    release([mem('a')]); await s.flush()
    expect(s.leave).toHaveBeenCalledTimes(1)
  })

  it('says the position is not going out after a geolocation error, until a fix arrives', async () => {
    s.session.start(G, 'A'); await s.flush()
    expect(s.session.state.noPosition).toBe(false)
    s.session.setGeoError()
    expect(s.session.state.noPosition).toBe(true)
    s.session.setFix(47, 19, 5)
    expect(s.session.state.noPosition).toBe(false)
  })

  it('says it too when no fix has arrived after 30 s, and not when one has', async () => {
    s.session.start(G, 'A')
    await s.advance(15000); expect(s.session.state.noPosition).toBe(false)
    await s.advance(15000); expect(s.session.state.noPosition).toBe(true)
    s.session.setFix(47, 19, 5)
    expect(s.session.state.noPosition).toBe(false)
    await s.advance(60000); expect(s.session.state.noPosition).toBe(false)
  })

  it('a first fix inside 30 s keeps it quiet, and stop clears it', async () => {
    s.session.start(G, 'A'); s.session.setFix(47, 19, 5)
    await s.advance(60000); expect(s.session.state.noPosition).toBe(false)
    s.session.setGeoError(); expect(s.session.state.noPosition).toBe(true)
    s.session.stop(); expect(s.session.state.noPosition).toBe(false)
  })

  it('stop leaves, keeps name and member, ignores a late reply', async () => {
    let resolve!: (m: Member[]) => void
    s.post.mockReturnValueOnce(new Promise(r => { resolve = r }))
    s.session.start(G, 'Ági')
    const member = s.session.state.member
    s.session.stop()
    expect(s.leave).toHaveBeenCalledWith(G, member)
    resolve([mem('z')]); await s.flush()
    expect(s.session.state).toMatchObject({status: 'idle', group: null, name: 'Ági', member, members: []})
    expect(JSON.parse(s.store.get('skimap-live')!)).toEqual({name: 'Ági', member})
    await s.advance(60000); expect(s.post).toHaveBeenCalledTimes(1)
  })

  it('resume restores the group with the same member id', async () => {
    s.session.start(G, 'Ági')
    const member = s.session.state.member
    const s2 = setup(Object.fromEntries(s.store))
    expect(s2.session.state.status).toBe('idle')
    s2.session.resume()
    expect(s2.session.state).toMatchObject({status: 'sharing', group: G, name: 'Ági', member})
    expect(s2.post.mock.calls[0][1]).toMatchObject({member})
  })

  it('resume without a persisted group does nothing; member id is stable', () => {
    s.session.resume()
    expect(s.post).not.toHaveBeenCalled()
    expect(s.session.state.member).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(setup(Object.fromEntries(s.store)).session.state.member).toBe(s.session.state.member)
  })

  it('survives corrupt storage', () => {
    const c = setup({'skimap-live': '{nope'})
    expect(c.session.state.member).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('notifies subscribers, until unsubscribed', async () => {
    const fn = vi.fn()
    const off = s.session.subscribe(fn)
    s.session.start(G, 'A'); await s.flush()
    expect(fn.mock.calls[fn.mock.calls.length - 1][0]).toMatchObject({status: 'sharing', members: [mem('a')]})
    const n = fn.mock.calls.length
    off(); s.session.stop()
    expect(fn).toHaveBeenCalledTimes(n)
  })
})
