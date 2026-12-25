import {
  cleanName, clearMeet, leaveGroup, newId, postPosition, setMeet,
  type LiveFailure, type Meet, type MeetInput, type Member,
} from './client'
import type {LatLon} from '../route/graph'

export type EtaSource = (meet: Meet, fix: {at: LatLon; t: number}, now: number) => number | null
export type MeetResult = 'ok' | 'busy' | 'offline' | 'not-member'

export interface LiveState {
  status: 'idle' | 'sharing' | 'offline' | 'ended' | 'full' | 'bad-name'
  group: string | null
  name: string
  member: string
  members: Member[]
  /** Sharing, but my own position is not going out: geolocation failed or no fix arrived in time. */
  noPosition: boolean
  /** The group's meeting point, or null. */
  meet: Meet | null
  /** False until a reply carries the meet key: an old server keeps the feature hidden. */
  supportsMeet: boolean
}

export interface SessionDeps {
  post: typeof postPosition
  leave: typeof leaveGroup
  setMeet: typeof setMeet
  clearMeet: typeof clearMeet
  now: () => number
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (h: unknown) => void
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
}

const KEY = 'skimap-live'
const INTERVAL_MS = 15000
const BUSY_RETRY_MS = 5000
const NO_FIX_MS = 30000
const FIX_MAX_AGE_MS = 60000
const MAX_ETA_S = 86400
/** A page that comes back this soon was reloaded: it goes on sharing. After that it asks first. */
const RESUME_MS = 5 * 60_000
/** Groups end after 12 unused hours, so an older one is forgotten. */
const FORGET_MS = 12 * 3600_000

/** `at`: when this phone last shared its position. */
interface Persisted { group?: string; name?: string; member?: string; at?: number }

export class LiveSession {
  state: LiveState
  private subs = new Set<(s: LiveState) => void>()
  private timer: unknown = null
  private visible = true
  /** When sharing started, and whether a fix has arrived since. */
  private startedAt = 0
  private gotFix = false
  private fix: {lat: number; lon: number; acc: number; t: number} | null = null
  private etaSource: EtaSource | null = null
  /** Bumped whenever the group changes, so late replies from an old group are ignored. */
  private epoch = 0
  /** Posts sent and not yet answered. */
  private inflight = 0
  /** Stopped while a post was in flight: that post may re-add us after the first leave, so leave again once it settles. */
  private leaveAfter: {group: string; member: string} | null = null

  constructor(private deps: SessionDeps) {
    let saved: Persisted = {}
    try {
      const parsed = JSON.parse(deps.storage.getItem(KEY) ?? '{}')
      if (parsed && typeof parsed === 'object') saved = parsed
    } catch { /* corrupt entry: start fresh */ }
    const member = typeof saved.member === 'string' && /^[A-Za-z0-9_-]{22}$/.test(saved.member) ? saved.member : newId()
    this.state = {
      status: 'idle', group: null, name: typeof saved.name === 'string' ? saved.name : '', member, members: [], noPosition: false,
      meet: null, supportsMeet: false,
    }
    const age = typeof saved.at === 'number' ? Math.abs(deps.now() - saved.at) : RESUME_MS + 1 // saved by an older app: ask
    if (typeof saved.group === 'string' && member === saved.member && age <= FORGET_MS) this.pending = {group: saved.group, ask: age > RESUME_MS}
    else if (member !== saved.member || saved.group !== undefined) this.persist()
  }

  /** The group this phone was sharing with when the page closed, and whether to ask before going on. */
  private pending: {group: string; ask: boolean} | null = null

  subscribe(fn: (s: LiveState) => void): () => void {
    this.subs.add(fn)
    return () => { this.subs.delete(fn) }
  }

  start(group: string, rawName: string): void {
    const name = cleanName(rawName)
    const old = this.state.group
    if (old && old !== group) void this.deps.leave(old, this.state.member)
    this.cancelTimer()
    this.epoch++
    this.pending = null
    if (this.leaveAfter?.group === group) this.leaveAfter = null
    this.startedAt = this.deps.now()
    this.gotFix = false
    this.set({status: 'sharing', group, name, members: [], noPosition: false, meet: null, supportsMeet: false})
    this.persist(group)
    if (this.visible) this.tick()
  }

  stop(): void {
    const {group, member} = this.state
    this.cancelTimer()
    this.epoch++
    this.pending = null
    this.set({status: 'idle', group: null, members: [], noPosition: false, meet: null, supportsMeet: false})
    this.persist()
    if (group) {
      void this.deps.leave(group, member)
      if (this.inflight > 0) this.leaveAfter = {group, member}
    }
  }

  setFix(lat: number, lon: number, acc: number): void {
    const first = this.fix === null
    this.fix = {lat, lon, acc, t: this.deps.now()}
    this.gotFix = true
    if (this.state.noPosition) this.set({noPosition: false})
    if (first && this.state.group && this.visible) this.tick()
  }

  setEtaSource(fn: EtaSource | null): void {
    this.etaSource = fn
  }

  async setMeet(m: MeetInput): Promise<MeetResult> {
    const {group, member, supportsMeet} = this.state
    if (!group || !supportsMeet) return 'offline'
    const epoch = this.epoch
    const attempt = async (): Promise<Awaited<ReturnType<typeof setMeet>>> => {
      let res = await this.deps.setMeet(group, member, m)
      if (res === 'busy' && epoch === this.epoch) {
        await new Promise<void>(r => { this.deps.setTimer(r, BUSY_RETRY_MS) })
        if (epoch === this.epoch) res = await this.deps.setMeet(group, member, m)
      }
      return res
    }
    let res = await attempt()
    if (res === 'not-member' && epoch === this.epoch) {
      // The server forgot us (no post for 10 minutes): post once to rejoin, then retry once.
      this.cancelTimer()
      this.timer = this.deps.setTimer(() => this.tick(), INTERVAL_MS)
      await this.send()
      if (epoch === this.epoch) res = await attempt()
    }
    if (epoch !== this.epoch) return 'offline'
    if (typeof res === 'object') {
      this.set({members: res.members, meet: res.meet ?? null})
      return 'ok'
    }
    return res === 'not-member' || res === 'busy' ? res : 'offline'
  }

  async clearMeet(): Promise<MeetResult> {
    const {group, member, supportsMeet} = this.state
    if (!group || !supportsMeet) return 'offline'
    const epoch = this.epoch
    const res = await this.deps.clearMeet(group, member)
    if (epoch !== this.epoch) return 'offline'
    if (res === 'ok') { this.set({meet: null}); return 'ok' }
    if (res === 'not-member') { this.tick(); return 'not-member' }
    return res === 'busy' ? 'busy' : 'offline'
  }

  /** The position watch failed (denied or unavailable). */
  setGeoError(): void {
    if (this.state.group && !this.state.noPosition) this.set({noPosition: true})
  }

  setVisible(visible: boolean): void {
    if (visible === this.visible) return
    this.visible = visible
    if (!this.state.group) return
    if (visible) this.tick()
    else this.cancelTimer()
  }

  /** Goes on with the group of the last visit after a reload. After a longer break nothing is sent:
   * the group is returned, for the app to ask about (then `start` or `forget`). */
  resume(): string | null {
    if (!this.pending || this.state.group) return null
    if (this.pending.ask) return this.pending.group
    this.start(this.pending.group, this.state.name)
    return null
  }

  /** The person does not want to go on with the group of the last visit. */
  forget(): void {
    if (!this.pending) return
    const {group} = this.pending
    this.pending = null
    this.persist()
    void this.deps.leave(group, this.state.member)
  }

  /** Posts now and schedules the next post. */
  private tick(): void {
    this.cancelTimer()
    this.timer = this.deps.setTimer(() => this.tick(), INTERVAL_MS)
    if (!this.gotFix && !this.state.noPosition && this.deps.now() - this.startedAt >= NO_FIX_MS) this.set({noPosition: true})
    void this.send()
  }

  private async send(): Promise<void> {
    const {group, member, name} = this.state
    if (!group) return
    const epoch = this.epoch
    this.inflight++
    let res: Awaited<ReturnType<typeof postPosition>>
    const {meet} = this.state
    const now = this.deps.now()
    const fresh = this.fix !== null && now - this.fix.t <= FIX_MAX_AGE_MS
    const raw = meet && this.fix && fresh && this.etaSource
      ? this.etaSource(meet, {at: [this.fix.lat, this.fix.lon], t: this.fix.t}, now)
      : null
    // The server rejects the whole post for anything but an integer in 0..86400.
    const eta = raw !== null && Number.isFinite(raw) && Math.round(raw) >= 0 && Math.round(raw) <= MAX_ETA_S ? Math.round(raw) : null
    try {
      res = await this.deps.post(group, {
        member, name, lat: this.fix?.lat ?? null, lon: this.fix?.lon ?? null, acc: this.fix?.acc ?? null, eta,
      })
    } finally {
      if (--this.inflight === 0 && this.leaveAfter) {
        const {group: g, member: m} = this.leaveAfter
        this.leaveAfter = null
        void this.deps.leave(g, m)
      }
    }
    if (epoch !== this.epoch) return
    if (typeof res === 'object') {
      this.persist(group)
      return this.set({status: 'sharing', members: res.members, meet: res.meet ?? null, supportsMeet: res.meet !== undefined})
    }
    this.fail(res)
  }

  private fail(why: LiveFailure): void {
    if (why === 'offline') return this.set({status: 'offline'})
    if (why === 'busy') {
      // Rate limited (e.g. first fix right after start): retry soon instead of waiting a full
      // interval. Replaces the pending timer, so retries never stack.
      if (this.visible) {
        this.cancelTimer()
        this.timer = this.deps.setTimer(() => this.tick(), BUSY_RETRY_MS)
      }
      return
    }
    this.cancelTimer()
    this.epoch++
    this.set({status: why, group: null, members: [], noPosition: false, meet: null, supportsMeet: false})
    this.persist()
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.deps.clearTimer(this.timer)
    this.timer = null
  }

  private set(patch: Partial<LiveState>): void {
    this.state = {...this.state, ...patch}
    for (const fn of [...this.subs]) fn(this.state)
  }

  private persist(group?: string): void {
    const {name, member} = this.state
    try {
      this.deps.storage.setItem(KEY, JSON.stringify(group ? {group, name, member, at: this.deps.now()} : {name, member}))
    } catch { /* storage full or blocked: sharing still works for this page load */ }
  }
}

let shared: LiveSession | null = null

export function defaultSession(): LiveSession {
  return shared ??= new LiveSession({
    post: postPosition,
    leave: leaveGroup,
    setMeet,
    clearMeet,
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: h => clearTimeout(h as ReturnType<typeof setTimeout>),
    storage: localStorage,
  })
}
