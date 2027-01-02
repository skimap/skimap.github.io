import {format, type StringKey} from '../i18n'
import {floor5, type HomeLift, spareFor} from '../route/home'
import type {Answer} from './useLeave'

type T = (k: StringKey) => string

export const hhmm = (s: number): string => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`

export function long(seconds: number, t: T): string {
    const n = Math.max(1, Math.round(seconds / 60))
    return n < 60 ? format(t('route.minutes'), {n}) : format(t('home.hours'), {h: Math.floor(n / 60), n: n % 60})
}

type Way = Extract<Answer, {kind: 'way'}>
/** "≈15:35" when a closing time is a guess, or whether a slope is open. */
export const leaveTime = ({way, guess, doubt}: Way): string => (guess || doubt ? '≈' : '') + hhmm(floor5(way.by))

/** What the small button says beside its house; null: only the house. */
export function buttonText(a: Answer | null, t: T): string | null {
    if (!a || a.kind === 'home' || a.kind === 'off') return null
    if (a.kind === 'noway') return '?'
    return a.state === 'none' ? a.doubt ? '?' : '✓' : a.state === 'late' ? t('home.lateShort') : a.state === 'now' ? t('home.nowShort') : leaveTime(a)
}

/** The same as a sentence. */
export function headline(a: Answer | null, t: T): string {
    if (!a || a.kind === 'home' || a.kind === 'off') return t('home.button')
    if (a.kind === 'noway') return t('home.noway')
    return a.state === 'none' ? t(a.doubt ? 'home.noneDoubt' : 'home.none') : a.state === 'late' ? t('home.late') : a.state === 'now' ? t('home.now') : format(t('home.leave'), {t: leaveTime(a)})
}

/** For the card of a place; null: there is nothing to say about it. */
export function fromHere(a: Answer | null, t: T): string | null {
    if (!a || a.kind === 'home' || a.kind === 'off') return null
    if (a.kind === 'noway') return t('home.noway')
    return a.state === 'none' ? t(a.doubt ? 'home.noneDoubt' : 'home.fromNone') : a.state === 'late' ? t('home.fromLate') : a.state === 'now' ? t('home.fromNow') : format(t('home.from'), {t: leaveTime(a)})
}

const {queue, margin} = spareFor(true)
/** The lift that closes too soon, when it is late: the first that sets the time of the way instead of what comes after it. */
export const tightest = (lifts: HomeLift[]): HomeLift | undefined => lifts.find(l => l.by >= l.last.at - margin - queue - 1) ?? lifts[0]

export const urgent = (a: Answer | null): 'soon' | 'bad' | null =>
    a?.kind === 'noway' ? 'bad' : a?.kind !== 'way' ? null : a.state === 'soon' ? 'soon' : a.state === 'now' || a.state === 'late' ? 'bad' : null
