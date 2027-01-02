// The slopes and lifts of a ski area as the signs beside them: what is reported of each, joined with what was measured.
import {hoursToday, type ResortStatus, type State} from '../status/status'
import type {Grade, MissingRun, Resort, ResortRun} from './resorts'

interface Named {
    key: string;
    /** The number on its sign; null where it has only a name. */
    no: string | null;
    name: string;
    /** As reported; null where nobody reports on it. */
    state: State | null;
}
export interface Slope extends Named {
    grade: Grade | null;
    /** Its numbers: measured, or estimated where nobody has recorded the area. */
    run: ResortRun | null;
    /** yes, no, or null where our map has no slope that fits the report. */
    recorded: boolean | null;
    /** The middle of a slope without numbers ([lon, lat]). */
    spot: [number, number] | null;
}
export const LIFT_KINDS = ['cabin', 'chair', 'drag', 'carpet', 'other'] as const
export type LiftKind = typeof LIFT_KINDS[number]
export interface Lift extends Named {
    tab: LiftKind;
    /** As the report calls its type. */
    kind: string;
    /** Its first and last ride today. */
    hours: string | null;
    /** The beginning of its line's id, and where that line begins ([lon, lat]). */
    line: string | null; spot: [number, number] | null;
}

const NO = /^([A-Z]{0,2}\d+(?:\.\d+)?[a-z]?)(?=[\s·•.–/-]|$)/i
const GRADE: Partial<Record<string, Grade>> = {easy: 0, intermediate: 1, difficult: 2}
const KIND: Partial<Record<string, LiftKind>> = {gondola: 'cabin', cable_car: 'cabin', funicular: 'cabin', chairlift: 'chair', drag_lift: 'drag', carpet: 'carpet'}

const split = (s: string): {no: string | null; name: string} => {
    const no = NO.exec(s.trim())?.[1] ?? null
    return {no, name: no === null ? s.trim() : s.trim().slice(no.length).replace(/^[\s·•.–/-]+/, '')}
}
/** What two lists must share to mean the same slope: its number, or its whole name where it has none. */
const mark = (s: string) => { const {no, name} = split(s); return (no ?? name).toLowerCase() }
const own = <V>(o: Record<string, V>, k: string): V | undefined => Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined

const inOrder = <T extends Named>(all: T[]): T[] => {
    const n = (x: T) => x.no === null ? Infinity : parseFloat(x.no.replace(/^\D+/, ''))
    return all.sort((a, b) => Number(a.no === null) - Number(b.no === null) || (a.no === null ? 0 : n(a) - n(b)) || (a.no ?? '').localeCompare(b.no ?? '') || a.name.localeCompare(b.name, undefined, {numeric: true}))
}

/** Every slope of the area: the reported ones, then the marked ones that no report names. A report and our map mean the
 *  same slope by its number; where that is missing or is there twice, by the lines of the map (`ties.runs`). */
export function slopesOf(resort: Resort, known: ResortStatus[]): Slope[] {
    type Ours = {label: string; run: ResortRun | null; gone: MissingRun | null}
    const ours: Ours[] = [...resort.runs.map(run => ({label: run.name, run, gone: null})), ...(resort.missing ?? []).map(gone => ({label: gone.name, run: null, gone}))]
    const marks = new Map<string, Ours[]>(), labels = new Map(ours.map(o => [o.label, o]))
    for (const o of ours) if (o.label) marks.set(mark(o.label), [...marks.get(mark(o.label)) ?? [], o])
    const facts = (o: Ours | undefined) => ({run: o?.run ?? null, recorded: o ? o.run !== null && o.run.rec > 0 : null, spot: o?.gone?.c ?? null})
    const seen = new Set<Ours>()

    const reported = known.flatMap(({ties, report}) => report.r.map((x, i): Slope => {
        const same = marks.get(mark(x.name)) ?? [], lines = (own(ties.runs, x.name) ?? []).flatMap(l => labels.get(l) ?? [])
        const its = same.length === 1 ? same[0] : same.find(o => lines.includes(o)) ?? same.find(o => split(o.label).name.toLowerCase() === split(x.name).name.toLowerCase()) ?? (same.length ? undefined : lines[0])
        for (const o of its ? [its, ...same.filter(o => lines.includes(o))] : []) seen.add(o)
        const {no, name} = split(x.name)
        return {key: `${ties.key} ${i}`, no, name: name || (its ? split(its.label).name : ''), grade: GRADE[x.kind] ?? (its?.run ?? its?.gone)?.signed ?? null, state: x.state, ...facts(its)}
    }))
    const rest = ours.filter(o => !seen.has(o)).map((o, i): Slope => ({key: `own ${i}`, ...split(o.label), grade: (o.run ?? o.gone)!.signed, state: null, ...facts(o)}))
    return inOrder([...reported, ...rest])
}

/** Is a part of it steeper than its marked colour? Slopes known from few recordings are not judged. */
export const isSteeper = (s: Slope): boolean => !!s.run && !s.run.rough && s.grade !== null && s.run.steeper > 0

export const liftsOf = (known: ResortStatus[], now: Date): Lift[] => inOrder(known.flatMap(({ties, report}) => report.l.map((x, i): Lift => ({
    key: `${ties.key} ${i}`, ...split(x.name), state: x.state, tab: KIND[x.kind] ?? 'other', kind: x.kind,
    hours: x.state === 'c' ? null : hoursToday(own(ties.hours, x.name), report.at, now),
    line: own(ties.lifts, x.name)?.[0] ?? null, spot: own(ties.spots, x.name) ?? null,
}))))

/** How many are open, of how many: by the resorts' own counts, else by their lists. Null where nobody says. */
export function openOf(known: ResortStatus[], which: 'lifts' | 'slopes'): [number, number] | null {
    const counts = known.flatMap(({report}) => {
        const list = report[which === 'lifts' ? 'l' : 'r']
        return report[which] ? [report[which]] : list.length ? [[list.filter(x => x.state === 'o').length, list.length]] : []
    })
    return counts.length ? [counts.reduce((n, c) => n + c[0], 0), counts.reduce((n, c) => n + c[1], 0)] : null
}
