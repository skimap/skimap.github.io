// The studio's calls to the day server (day/studio.py, day/tracks.py, day/decisions.py). The JSON
// shapes mirror the server's rows exactly. A resort name goes in the query, never in the path.
import type {Polygon, MultiPolygon} from 'geojson'
import type {Person} from '../day/person'
import {dayRequest, type DayResult, type ReportedItem} from '../day/client'

export type Role = 'owner' | 'editor'
/** keep: the [first, last] point index kept; cuts: [from, to] index ranges removed inside it. */
export type Edits = {keep: [number, number] | null; cuts: [number, number][]}
export type TrackState = 'map' | 'unsorted' | 'bin'

export interface TrackRow {
  id: string
  source: 'day' | 'archive'
  /** archive files only: the file's path */
  label: string | null
  resort: string | null
  skier: string | null
  /** whose ski day it is; null for an archive file, missing from an older server */
  person?: Person | null
  date: string | null
  state: TrackState
  /** a person approved it */
  checked: boolean
  /** somebody pressed Official; an older server does not say */
  official?: boolean
  edits: Edits | null
  points: number | null
  parts: number
  hidden: boolean
  added: string | null
  /** epoch seconds */
  changed: number | null
  /** [west, south, east, north] */
  bbox: [number, number, number, number] | null
  /** what looks wrong about the points: 'jump', 'fast', 'outside', or 'cleaned': much descent was removed (listing rows only) */
  warnings?: string[]
  /** length after edits (listing rows only) */
  km?: number | null
  /** ski days only, from a newer server: metres recorded (lifts included), and whether a removed part was put back */
  recorded?: number | null
  restored?: boolean
  /** the log row of the change just made (the answer to a track action only) */
  log?: number
}
export interface ResortCount { resort: string | null; new: number; reports: number; unsorted: number }
export type StudioReport = ReportedItem & {track?: string}
export interface ResortData { tracks: TrackRow[]; reports: StudioReport[] }
export type Level = 0 | 1 | 2
export interface DecisionRow {
  id: string
  shape: Polygon | MultiPolygon
  resort: string | null
  seg: string | null
  version: string | null
  accept: boolean
  hide: boolean
  run: string | null
  signed: Level | null
  grade: Level | null
  active: boolean
  /** epoch seconds */
  changed: number
  /** the log row of the change just made (the answer to a decision only) */
  log?: number
}
/** A decision to create (no id, with shape) or replace (id); the verdict is taken as sent, omitted meaning off. */
export interface DecideBody {
  id?: string
  shape?: Polygon | MultiPolygon
  resort?: string | null
  seg?: string | null
  version?: string | null
  accept?: boolean
  hide?: boolean
  run?: string | null
  signed?: Level | null
  grade?: Level | null
}
export interface LogEntry {
  id: number
  /** epoch seconds */
  at: number
  role: Role | 'visitor'
  /** the last six characters of the account id */
  who: string
  /** the name of who did it, if they gave one; an older server does not say */
  name?: string | null
  /** whose ski day it was done to; null for anything else */
  person?: Person | null
  /** how many files an action on several was on (one: `target` says which); an older server does not say */
  files?: number | null
  action: string
  kind: string
  target: string
  undone: boolean
  undoable: boolean
}
export type TrackAction = 'accept' | 'bin' | 'restore' | 'meta' | 'edits' | 'put_back'
export type RemovedWhy = 'lift' | 'flat' | 'slow' | 'short' | 'road' | 'jump'
/** A part the automatic cleaning took off a ski day (day/removed.py). `span` names it; `drop` is in metres, negative for a climb. */
export interface RemovedPart { span: [number, number]; why: RemovedWhy; m: number; drop: number; points: [number, number, number][] }
/** `private`: an end of the day was cut too, because it could show a home; it is not in the list. */
export interface Removed { removed: RemovedPart[]; private: boolean }
/** One stored piece of a track: [lat, lon, ele | null, t | null] points. */
export interface TrackPoints { row: TrackRow; pieces: (number | null)[][][]; editable: boolean }

const post = (path: string, body: unknown, token: string) => dayRequest<never>(path, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}, token) as Promise<DayResult<any>>

export const studioResorts = (token: string) =>
  dayRequest<{resorts: ResortCount[]; role: Role}>('/day/studio/resorts', {}, token)
export const studioResort = (resort: string | null, token: string) =>
  dayRequest<ResortData>(resort === null ? '/day/studio/resort?unknown=1'
    : `/day/studio/resort?name=${encodeURIComponent(resort)}`, {}, token)
export const studioReports = (token: string) => dayRequest<{reported: StudioReport[]}>('/day/studio/reports', {}, token)
export const studioTrack = (id: string, token: string) =>
  dayRequest<TrackPoints>(`/day/studio/track?id=${encodeURIComponent(id)}`, {}, token)
export const studioRemoved = (id: string, token: string) =>
  dayRequest<Removed>(`/day/studio/removed?id=${encodeURIComponent(id)}`, {}, token)
export const trackAction = (id: string, action: TrackAction, extra: Record<string, unknown>, token: string): Promise<DayResult<TrackRow>> =>
  post('/day/studio/track', {...extra, id, action}, token)
export type BatchAction = 'accept' | 'bin' | 'hide' | 'official' | 'unofficial'
export interface BatchResult { results: {id: string; ok: boolean; error: string | null}[]; log: number | null }
/** One action on many tracks: one server call and one log row (at most 500 ids). */
export const studioBatch = (token: string, ids: string[], action: BatchAction): Promise<DayResult<BatchResult>> =>
  post('/day/studio/tracks', {ids, action, body: {}}, token)
export const studioBin = (token: string) => dayRequest<{tracks: TrackRow[]}>('/day/studio/bin', {}, token)
export const emptyBin = (token: string): Promise<DayResult<{removed: number}>> => post('/day/studio/bin/empty', {}, token)
export const studioDecisions = (token: string) => dayRequest<{decisions: DecisionRow[]}>('/day/studio/decisions', {}, token)
export const decide = (body: DecideBody, token: string): Promise<DayResult<DecisionRow>> => post('/day/studio/decision', body, token)
/** Puts the map before `from` back. The server makes three GitHub calls for it, so it gets more time. */
export const undoMap = (from: string, token: string): Promise<DayResult<void>> =>
  dayRequest<void>('/day/studio/undo-map', {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({from})}, token, 20_000)
export const studioLog = (before: number | null, token: string) =>
  dayRequest<{entries: LogEntry[]; more: boolean}>(before === null ? '/day/studio/log' : `/day/studio/log?before=${before}`, {}, token)
export const undo = (id: number, token: string): Promise<DayResult<void>> => post('/day/studio/undo', {id}, token)
