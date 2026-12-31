// Who took which way where the group splits up, when each is expected, and how old that news is. The phones are away on the
// slope, so nothing here counts down: a time of day stays true until somebody hears better.
import type {Member, WayKind} from './client'
import {STALE_ETA_S} from './meetLogic'

export interface SplitGroup {
  way: WayKind
  /** This person is in it. */
  mine: boolean
  /** The others in it. */
  names: string[]
  /** When the last one of them is expected, in ms; null when nobody knows. */
  at: number | null
  /** All of them have got there. */
  there: boolean
}
export interface SplitNews {
  /** The person's own way first. */
  groups: SplitGroup[]
  /** Who has not chosen. */
  waiting: string[]
  /** Whose news is old while they are still on the way, and by how many minutes. */
  old: {name: string; min: number}[]
  /** When everybody is expected, in ms; null when nobody is on the way or nothing is known. */
  last: number | null
  allThere: boolean
}

/** `way`: this person's own, which is newer than what the server said. `elapsed`: seconds since `members` came. */
export function splitNews(members: Member[], me: string, way: WayKind | null, elapsed: number, now: number): SplitNews {
  const all = members.map(m => {
    const own = m.id === me, its = own ? way : m.way ?? null, known = its !== null && its === m.way
    return {name: m.name, own, way: its, there: known && !!m.there, at: known && typeof m.due === 'number' ? now + (m.due - elapsed) * 1000 : null, age: m.age + elapsed}
  })
  const groups = (['hard', 'easy'] as const).flatMap((kind): SplitGroup[] => {
    const its = all.filter(m => m.way === kind)
    if (!its.length) return []
    const times = its.flatMap(m => m.there || m.at === null ? [] : [m.at])
    return [{way: kind, mine: its.some(m => m.own), names: its.filter(m => !m.own).map(m => m.name), at: times.length ? Math.max(...times) : null, there: its.every(m => m.there)}]
  }).sort((a, b) => Number(b.mine) - Number(a.mine))
  const times = groups.flatMap(g => g.at === null ? [] : [g.at])
  return {
    groups,
    waiting: all.filter(m => m.way === null && !m.own).map(m => m.name),
    old: all.filter(m => !m.own && m.way !== null && !m.there && m.age >= STALE_ETA_S).map(m => ({name: m.name, min: Math.floor(m.age / 60)})),
    last: times.length ? Math.max(...times) : null,
    allThere: all.length > 1 && all.every(m => m.there),
  }
}
