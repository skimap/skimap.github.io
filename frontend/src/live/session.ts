import {
  cleanName, clearMeet, leaveGroup, newId, postPosition, setMeet,
  type LiveFailure, type Meet, type MeetInput, type Member, type WayKind,
} from './client'
import type {LatLon} from '../route/graph'

/** `way`: the one that this person took, where the group splits up. */
export type EtaSource = (meet: Meet, fix: {at: LatLon; t: number}, now: number, way: WayKind | null) => number | null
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
  /** The server knows groups that split up. */
  supportsSplit: boolean
  /** The way this person takes, where the group splits up. */
  way: WayKind | null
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
/** On the way to where a split group meets again the phone is in a pocket, and the app is often closed by the time it is taken out. */
const RESUME_SPLIT_MS = 60 * 60_000
/** The server forgets a meeting point after this. */
const MEET_TTL_S = 3 * 3600
/** The server takes one post in this time from a phone. */
const POST_GAP_MS = 5200
/** Groups end after 12 unused hours, so an older one is forgotten. */
const FORGET_MS = 12 * 3600_000

/** `at`: when this phone last shared its position. */
interface Persisted { group?: string; name?: string; member?: string; at?: number; split?: Agreed }
/** What was agreed when the group split up, and the last news of everybody, as of `at`: there without a network and after the page was closed. */
interface Agreed { at: number; meet: Meet; members: Member[]; way: WayKind | null }

/** What is saved of it, brought to now; no positions. Null: there is none, or the meeting point is over. */
function agreedNow(a: Agreed | undefined, now: number): Omit<Agreed, 'at'> | null {
  if (!a || typeof a.at !== 'number' || !a.meet?.split || !Array.isArray(a.members)) return null
  const past = Math.max(0, now - a.at) / 1000
  if (a.meet.age + past > MEET_TTL_S) return null
  return {way: a.way ?? null, meet: {...a.meet, age: a.meet.age + past}, members: a.members.map(m => ({...m, age: m.age + past, ...(typeof m.due === 'number' ? {due: m.due - past} : {})}))}
}
const NOTHING_SHARED = {members: [] as Member[], noPosition: false, meet: null, supportsMeet: false, supportsSplit: false, way: null}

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
  /** The time planned when the way was picked, until the phone knows a better one. */
  private atPick: {eta: number; t: number} | null = null
  private sentAt = -Infinity
  /** When the ages in `members` and `meet` were right. */
  private newsAt = 0
  /** The page was just taken out again: the first new position goes out at once. */
  private woke = false

  constructor(private deps: SessionDeps) {
    let saved: Persisted = {}
    try {
      const parsed = JSON.parse(deps.storage.getItem(KEY) ?? '{}')
      if (parsed && typeof parsed === 'object') saved = parsed
    } catch { /* corrupt entry: start fresh */ }
    const member = typeof saved.member === 'string' && /^[A-Za-z0-9_-]{22}$/.test(saved.member) ? saved.member : newId()
    this.state = {
      status: 'idle', group: null, name: typeof saved.name === 'string' ? saved.name : '', member, ...NOTHING_SHARED,
    }
    const age = typeof saved.at === 'number' ? Math.abs(deps.now() - saved.at) : RESUME_MS + 1 // saved by an older app: ask
    if (typeof saved.group === 'string' && member === saved.member && age <= FORGET_MS) {
      const agreed = agreedNow(saved.split, deps.now())
      this.pending = {group: saved.group, ask: age > (agreed?.way ? RESUME_SPLIT_MS : RESUME_MS), agreed}
    }
    else if (member !== saved.member || saved.group !== undefined) this.persist()
  }

  /** The group this phone was sharing with when the page closed, and whether to ask before going on. */
  private pending: {group: string; ask: boolean; agreed: Omit<Agreed, 'at'> | null} | null = null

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
    const agreed = this.pending?.group === group ? this.pending.agreed : null
    this.pending = null
    this.atPick = null
    if (this.leaveAfter?.group === group) this.leaveAfter = null
    this.startedAt = this.deps.now()
    this.gotFix = false
    this.set({status: 'sharing', group, name, ...NOTHING_SHARED, ...(agreed ? {...agreed, supportsMeet: true, supportsSplit: true} : {})})
    this.persist(group)
    if (this.visible) this.tick()
  }

  stop(): void {
    const {group, member} = this.state
    this.cancelTimer()
    this.epoch++
    this.pending = null
    this.set({status: 'idle', group: null, ...NOTHING_SHARED})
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
    if (!this.state.group || !this.visible) return
    if (first) this.tick()
    else if (this.woke && this.state.meet?.split) {
      this.cancelTimer()
      this.timer = this.deps.setTimer(() => this.tick(), Math.max(0, this.sentAt + POST_GAP_MS - this.deps.now()))
    }
    this.woke = false
  }

  /** This person takes that way (null: none any more). `eta`: the seconds that it was planned to take. */
  setWay(way: WayKind | null, eta: number | null = null): void {
    if (!this.state.group || !this.state.meet?.split) return
    this.atPick = way && eta !== null ? {eta, t: this.deps.now()} : null
    this.set({way})
    this.persist(this.state.group)
    if (this.visible) this.tick()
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
      this.set({members: res.members, meet: res.meet ?? null, way: this.wayIn(res.meet)})
      this.persist(group)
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
    if (res === 'ok') { this.set({meet: null, way: null}); this.persist(group); return 'ok' }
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
    if (visible) { this.woke = true; this.tick() } else this.cancelTimer()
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
    this.sentAt = this.deps.now()
    let res: Awaited<ReturnType<typeof postPosition>>
    const {meet, way} = this.state
    const now = this.deps.now()
    const fresh = this.fix !== null && now - this.fix.t <= FIX_MAX_AGE_MS
    const raw = meet && this.fix && fresh && this.etaSource
      ? this.etaSource(meet, {at: [this.fix.lat, this.fix.lon], t: this.fix.t}, now, way)
      : null
    const atPick = this.atPick
    const pick = meet?.split && way ? {split: meet.split.id, way} : undefined
    // A position from before the pocket is no news of where this person is now.
    const at = pick && !fresh ? null : this.fix
    // The server rejects the whole post for anything but an integer in 0..86400.
    const known = raw !== null && Number.isFinite(raw) && Math.round(raw) >= 0 && Math.round(raw) <= MAX_ETA_S ? Math.round(raw) : null
    const eta = known ?? (pick && atPick ? Math.max(1, Math.min(MAX_ETA_S, Math.round(atPick.eta - (now - atPick.t) / 1000))) : null)
    try {
      res = await this.deps.post(group, {
        member, name, lat: at?.lat ?? null, lon: at?.lon ?? null, acc: at?.acc ?? null, eta, ...(pick ? {pick} : {}),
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
      if (pick && this.atPick === atPick) this.atPick = null // the server keeps it from now on
      this.set({status: 'sharing', members: res.members, meet: res.meet ?? null, supportsMeet: res.meet !== undefined, supportsSplit: !!res.split, way: this.wayIn(res.meet)})
      return this.persist(group)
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
    this.set({status: why, group: null, ...NOTHING_SHARED})
    this.persist()
  }

  /** The chosen way, as long as it is of the same split. */
  private wayIn(meet: Meet | null | undefined): WayKind | null {
    return meet?.split && meet.split.id === this.state.meet?.split?.id ? this.state.way : null
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.deps.clearTimer(this.timer)
    this.timer = null
  }

  private set(patch: Partial<LiveState>): void {
    if (patch.members) this.newsAt = this.deps.now()
    this.state = {...this.state, ...patch}
    for (const fn of [...this.subs]) fn(this.state)
  }

  private persist(group?: string): void {
    const {name, member, meet, members, way} = this.state, at = this.deps.now()
    const split: Agreed | undefined = meet?.split && {at: this.newsAt, meet, way, members: members.map(m => ({...m, lat: null, lon: null, acc: null, eta: null}))}
    try {
      this.deps.storage.setItem(KEY, JSON.stringify(group ? {group, name, member, at, split} : {name, member}))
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
