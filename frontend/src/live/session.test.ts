import {beforeEach, describe, expect, it, vi} from 'vitest'
import type {Meet, Member, PostOk} from './client'
import {LiveSession, type SessionDeps} from './session'

const G = 'g'.repeat(22)
const mem = (id: string): Member => ({id, name: id, lat: 1, lon: 2, acc: 3, age: 0, eta: null})

const meet: Meet = {lat: 47.2, lon: 12.7, label: 'Top', mode: 'blue', noLifts: false, by: 'a', age: 0}

function setup(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  let t = 0
  const timers = new Map<number, {fn: () => void; at: number}>()
  let nextId = 1
  const post = vi.fn(async (..._a: unknown[]): Promise<PostOk | 'offline' | 'ended' | 'busy' | 'full'> => ({members: [mem('a')], meet: undefined}))
  const setMeet = vi.fn(async (..._a: unknown[]): Promise<PostOk | 'offline' | 'busy' | 'not-member'> => ({members: [mem('a')], meet}))
  const clearMeet = vi.fn(async (..._a: unknown[]): Promise<'ok' | 'offline' | 'busy' | 'not-member'> => 'ok')
  const leave = vi.fn(async () => {})
  const deps: SessionDeps = {
    post: post as unknown as SessionDeps['post'], leave,
    setMeet: setMeet as unknown as SessionDeps['setMeet'], clearMeet: clearMeet as unknown as SessionDeps['clearMeet'],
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
  const setTime = (ms: number) => { t = ms }
  const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }
  return {deps, setTime, post, leave, setMeet, clearMeet, store, timers, advance, flush, session: new LiveSession(deps)}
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
    let release: (m: PostOk) => void = () => {}
    s.post.mockImplementationOnce(() => new Promise(r => { release = r as typeof release }))
    s.session.start(G, 'A')
    s.session.stop()
    expect(s.leave).toHaveBeenCalledTimes(1)
    release({members: [mem('a')], meet: undefined}); await s.flush()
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
    let release: (m: PostOk) => void = () => {}
    s.post.mockImplementationOnce(() => new Promise(r => { release = r as typeof release }))
    s.session.start(G, 'A'); s.session.stop(); s.session.start(G, 'A')
    release({members: [mem('a')], meet: undefined}); await s.flush()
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
    let resolve!: (m: PostOk) => void
    s.post.mockReturnValueOnce(new Promise(r => { resolve = r }))
    s.session.start(G, 'Ági')
    const member = s.session.state.member
    s.session.stop()
    expect(s.leave).toHaveBeenCalledWith(G, member)
    resolve({members: [mem('z')], meet: undefined}); await s.flush()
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

  describe('coming back later', () => {
    const MIN = 60_000
    /** The page was closed `ms` after the last shared position. */
    const after = async (ms: number | null) => {
      s.session.start(G, 'Ági'); await s.flush()
      const saved = JSON.parse(s.store.get('skimap-live')!)
      if (ms === null) delete saved.at
      else saved.at = -ms
      return setup({'skimap-live': JSON.stringify(saved)})
    }
    it('goes on by itself after a reload', async () => {
      const b = await after(4 * MIN)
      expect(b.session.resume()).toBeNull()
      expect(b.post).toHaveBeenCalledTimes(1)
    })
    it.each([['six minutes', 6 * MIN], ['an app that saved no time', null]])('asks and sends nothing after %s', async (_n, ms) => {
      const b = await after(ms)
      expect(b.session.resume()).toBe(G)
      expect(b.session.resume()).toBe(G)
      expect(b.post).not.toHaveBeenCalled()
      b.session.start(G, 'Ági')
      expect(b.post).toHaveBeenCalledTimes(1)
    })
    it('forgets and leaves the group when the answer is no', async () => {
      const b = await after(60 * MIN)
      b.session.forget()
      expect(b.session.resume()).toBeNull()
      expect(b.leave).toHaveBeenCalledWith(G, b.session.state.member)
      expect(JSON.parse(b.store.get('skimap-live')!).group).toBeUndefined()
    })
    it('forgets a group older than 12 hours', async () => {
      const b = await after(13 * 60 * MIN)
      expect(b.session.resume()).toBeNull()
      expect(JSON.parse(b.store.get('skimap-live')!).group).toBeUndefined()
    })
  })

  it('cleans the name, and stops with its own reason when the server refuses it', async () => {
    s.post.mockResolvedValueOnce('bad-name' as never)
    s.session.start(G, '\u202eÁgi\u0007 ')
    expect(s.post.mock.calls[0][1]).toMatchObject({name: 'Ági'})
    await s.flush()
    expect(s.session.state).toMatchObject({status: 'bad-name', group: null})
    expect(s.timers.size).toBe(0)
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

  describe('meet', () => {
    const lastPost = () => s.post.mock.calls[s.post.mock.calls.length - 1][1]
    const withMeet = async () => {
      s.post.mockResolvedValue({members: [mem('a')], meet})
      s.session.start(G, 'A'); await s.flush()
    }
    it('a reply without the meet key leaves supportsMeet false', async () => {
      s.session.start(G, 'A'); await s.flush()
      expect(s.session.state).toMatchObject({meet: null, supportsMeet: false})
    })
    it('a reply with meet exposes it; null keeps supportsMeet true', async () => {
      await withMeet()
      expect(s.session.state).toMatchObject({meet, supportsMeet: true})
      s.post.mockResolvedValue({members: [], meet: null})
      await s.advance(15000); await s.flush()
      expect(s.session.state).toMatchObject({meet: null, supportsMeet: true})
    })
    it('posts eta null while there is no meet, and without source or fix', async () => {
      const src = vi.fn(() => 420)
      s.session.setEtaSource(src)
      s.session.start(G, 'A'); await s.flush()
      s.session.setFix(47, 19, 5)
      expect(s.post.mock.calls[1][1]).toMatchObject({eta: null})
      expect(src).not.toHaveBeenCalled()
    })
    it('posts the eta source answer while a meet exists', async () => {
      await withMeet()
      const src = vi.fn(() => 420)
      s.session.setEtaSource(src)
      s.session.setFix(47, 19, 5)
      expect(s.post.mock.calls[1][1]).toMatchObject({eta: 420})
      expect(src).toHaveBeenCalledTimes(1)
      expect(src).toHaveBeenCalledWith(meet, {at: [47, 19], t: 0}, 0, null)
    })
    it('posts eta null without an eta source or without a fix', async () => {
      await withMeet()
      s.session.setFix(47, 19, 5)
      expect(s.post.mock.calls[1][1]).toMatchObject({eta: null})
      s.session.setEtaSource(() => 5)
      const s2 = setup(); s2.post.mockResolvedValue({members: [], meet})
      s2.session.setEtaSource(() => 5); s2.session.start(G, 'A'); await s2.flush()
      await s2.advance(15000)
      expect(s2.post.mock.calls[1][1]).toMatchObject({eta: null})
    })
    const input = {lat: 1, lon: 2, label: 'x', mode: 'red' as const, noLifts: false}
    it('setMeet calls the dep and shows the reply meet at once', async () => {
      await withMeet()
      const m2 = {...meet, label: 'New'}
      s.setMeet.mockResolvedValueOnce({members: [mem('a')], meet: m2})
      expect(await s.session.setMeet(input)).toBe('ok')
      expect(s.setMeet).toHaveBeenCalledWith(G, s.session.state.member, input)
      expect(s.session.state.meet).toEqual(m2)
    })
    it('setMeet without supportsMeet returns offline and does not call', async () => {
      s.session.start(G, 'A'); await s.flush()
      expect(await s.session.setMeet(input)).toBe('offline')
      expect(s.setMeet).not.toHaveBeenCalled()
    })
    it('setMeet retries once after 5 s when busy', async () => {
      await withMeet()
      s.setMeet.mockResolvedValueOnce('busy')
      const p = s.session.setMeet(input)
      await s.flush(); await s.advance(5000)
      expect(await p).toBe('ok')
      expect(s.setMeet).toHaveBeenCalledTimes(2)
    })
    it('setMeet not-member posts at once, retries once, then returns not-member', async () => {
      await withMeet()
      s.setMeet.mockResolvedValue('not-member')
      const before = s.post.mock.calls.length
      expect(await s.session.setMeet(input)).toBe('not-member')
      expect(s.post.mock.calls.length).toBe(before + 1)
      expect(s.setMeet).toHaveBeenCalledTimes(2)
    })
    it('setMeet not-member then success after the rejoin post', async () => {
      await withMeet()
      s.setMeet.mockResolvedValueOnce('not-member')
      expect(await s.session.setMeet(input)).toBe('ok')
      expect(s.setMeet).toHaveBeenCalledTimes(2)
    })
    it('clearMeet clears on ok and keeps on failure', async () => {
      await withMeet()
      s.clearMeet.mockResolvedValueOnce('offline')
      expect(await s.session.clearMeet()).toBe('offline')
      expect(s.session.state.meet).toEqual(meet)
      expect(await s.session.clearMeet()).toBe('ok')
      expect(s.session.state.meet).toBeNull()
    })
    it('a 429 on a post keeps the state and retries after 5 s', async () => {
      await withMeet()
      await s.advance(15000); await s.flush()
      s.post.mockResolvedValueOnce('busy')
      const n = s.post.mock.calls.length
      await s.advance(15000); await s.flush()
      expect(s.post).toHaveBeenCalledTimes(n + 1)
      expect(s.session.state).toMatchObject({status: 'sharing', meet})
      await s.advance(4999); expect(s.post).toHaveBeenCalledTimes(n + 1)
      await s.advance(1); expect(s.post).toHaveBeenCalledTimes(n + 2)
    })
    it('calls the eta source once per post that goes out, also across a busy retry', async () => {
      await withMeet()
      const src = vi.fn(() => 100)
      s.session.setEtaSource(src)
      s.session.setFix(47, 19, 5)
      await s.flush()
      expect(src).toHaveBeenCalledTimes(1)
      s.post.mockResolvedValueOnce('busy')
      await s.advance(15000); await s.flush()
      expect(src).toHaveBeenCalledTimes(2)
      await s.advance(5000); await s.flush()
      expect(src).toHaveBeenCalledTimes(3)
      expect(s.post).toHaveBeenCalledTimes(src.mock.calls.length + 1)
    })
    it('does not use a fix older than 60 s', async () => {
      await withMeet()
      const src = vi.fn(() => 100)
      s.session.setEtaSource(src)
      s.session.setFix(47, 19, 5)
      expect(src).toHaveBeenCalledTimes(1)
      await s.advance(15000); await s.flush()
      expect(lastPost()).toMatchObject({eta: 100})
      await s.advance(45000); await s.flush()      // fix is now exactly 60 s old: still fresh
      expect(lastPost()).toMatchObject({eta: 100})
      const calls = src.mock.calls.length
      await s.advance(15000); await s.flush()      // 75 s old
      expect(src).toHaveBeenCalledTimes(calls)
      expect(lastPost()).toMatchObject({eta: null})
    })
    it.each([[12.6, 13], [0, 0], [86400, 86400], [86401, null], [-1, null], [NaN, null], [Infinity, null]])(
      'sends eta %s as %s', async (given, sent) => {
        await withMeet()
        s.session.setEtaSource(() => given)
        s.session.setFix(47, 19, 5)
        expect(lastPost()).toMatchObject({eta: sent})
      })
    it('stop forgets the meet; a late setMeet reply is ignored', async () => {
      await withMeet()
      let release!: (v: PostOk) => void
      s.setMeet.mockReturnValueOnce(new Promise(r => { release = r }))
      const p = s.session.setMeet(input)
      s.session.stop()
      expect(s.session.state).toMatchObject({meet: null, supportsMeet: false})
      release({members: [], meet}); await p
      expect(s.session.state.meet).toBeNull()
    })
  })

  describe('a group that split up', () => {
    const split: Meet = {...meet, split: {id: 'one', via: [[47.1, 12.6]]}}
    const friend: Member = {...mem('b'), way: 'hard', due: 600, there: false}
    const reply = (m: Meet | null = split): PostOk => ({members: [mem('a'), friend], meet: m, split: true})
    const last = () => s.post.mock.calls[s.post.mock.calls.length - 1][1] as Record<string, unknown>
    const begin = async () => { s.post.mockResolvedValue(reply()); s.session.start(G, 'A'); s.session.setFix(47, 12, 5); await s.flush(); await s.advance(15000); await s.flush() }

    it('is offered only by a server that knows it', async () => {
      s.session.start(G, 'A'); await s.flush()
      expect(s.session.state.supportsSplit).toBe(false)
      s.post.mockResolvedValueOnce(reply(null))
      await s.advance(15000); await s.flush()
      expect(s.session.state.supportsSplit).toBe(true)
    })
    it('sends the chosen way at once with the time planned for it, and the way alone after that', async () => {
      await begin()
      s.session.setWay('hard', 700); await s.flush()
      expect(last()).toMatchObject({pick: {split: 'one', way: 'hard'}, eta: 700})
      expect(s.session.state.way).toBe('hard')
      await s.advance(15000)
      expect(last()).toMatchObject({pick: {split: 'one', way: 'hard'}, eta: null})
    })
    it('keeps the planned time until it has gone out, less what has passed', async () => {
      await begin()
      s.post.mockResolvedValueOnce('offline')
      s.session.setWay('easy', 700); await s.flush()
      await s.advance(15000)
      expect(last()).toMatchObject({eta: 685})
    })
    it('forgets the way with its split', async () => {
      await begin()
      s.session.setWay('hard', 700); await s.flush()
      s.post.mockResolvedValue(reply({...split, split: {id: 'two', via: [[47.1, 12.6]]}}))
      await s.advance(15000); await s.flush()
      expect(s.session.state.way).toBeNull()
      await s.advance(15000)
      expect(last().pick).toBeUndefined()
    })
    it('sends no old position when the phone is taken out, and the first new one as soon as the server takes it', async () => {
      await begin()
      s.session.setWay('hard', 700); await s.flush()
      s.session.setVisible(false); await s.advance(600_000)
      s.session.setVisible(true); await s.flush()
      expect(last()).toMatchObject({lat: null, eta: null, pick: {way: 'hard'}})
      const n = s.post.mock.calls.length
      await s.advance(1000); s.session.setFix(47.2, 12.7, 5)
      await s.advance(4000); expect(s.post).toHaveBeenCalledTimes(n)
      await s.advance(300); expect(s.post).toHaveBeenCalledTimes(n + 1)
      expect(last()).toMatchObject({lat: 47.2})
    })

    const reopened = (after: number) => {
      const again = setup(Object.fromEntries(s.store))
      again.setTime(after)
      again.post.mockResolvedValue('offline')
      const session = new LiveSession(again.deps)
      return {...again, session}
    }
    it('is there again without a network after the page was closed, with the news as old as they are and no positions', async () => {
      await begin()
      s.session.setWay('hard', 700); await s.flush()
      const r = reopened(15000 + 20 * 60_000)
      expect(r.session.resume()).toBeNull()
      await r.flush()
      expect(r.session.state).toMatchObject({status: 'offline', group: G, way: 'hard', meet: {split: {id: 'one'}, age: 1200}})
      expect(r.session.state.members[1]).toMatchObject({id: 'b', way: 'hard', due: -600, age: 1200, lat: null})
    })
    it('does not make old news new when it is saved again', async () => {
      await begin()
      s.post.mockResolvedValue('offline')
      await s.advance(60_000)
      s.session.setWay('hard', 700); await s.flush()
      expect(JSON.parse(s.store.get('skimap-live')!)).toMatchObject({at: 75_000, split: {at: 15_000}})
    })
    it('asks before it goes on after an hour, and without a chosen way after five minutes', async () => {
      await begin()
      expect(reopened(15000 + 6 * 60_000).session.resume()).toBe(G)
      s.session.setWay('hard', 700); await s.flush()
      expect(reopened(15000 + 61 * 60_000).session.resume()).toBe(G)
    })
    it('is gone when the meeting point is over, ended or the group is left', async () => {
      await begin()
      s.session.setWay('hard', 700); await s.flush()
      expect(await s.session.clearMeet()).toBe('ok')
      expect(s.session.state).toMatchObject({meet: null, way: null})
      expect(JSON.parse(s.store.get('skimap-live')!).split).toBeUndefined()
    })
  })
})
