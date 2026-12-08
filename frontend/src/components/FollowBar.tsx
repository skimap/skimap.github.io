import type {ReactNode} from 'react'
import {format, StringKey, useLang} from '../i18n'
import type {BarInfo} from '../route/follow'
import type {Step} from '../route/graph'
import {stepName} from './RouteSheet'

interface FollowBarProps {
    /** null: no route from here right now. */
    info: BarInfo | null;
    /** The step after the next one, for line 2 while walking. */
    after?: Step | null;
    noWay: boolean;
    /** Tap the bar: open the route sheet. */
    onOpen: () => void;
    onStop: () => void;
}

const meters = (m: number) => m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(0, Math.round(m / 10) * 10)} m`;

function StepIcon({kind}: {kind: Step['kind']}) {
    return (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"
             strokeLinejoin="round" aria-hidden="true" className="shrink-0" data-kind={kind}>
            {kind === 'ski' && <path d="M12 4v16M6 14l6 6 6-6"/>}
            {kind === 'lift' && <path d="M12 20V4M6 10l6-6 6 6"/>}
            {kind === 'walk' && <><circle cx="13" cy="4.5" r="1.8"/><path d="M12 8l-2 5 3 3v5M12 8l3 3 3 1M10 13l-3 5"/></>}
        </svg>
    );
}

/** The two-line bar shown while following a route: big type on a solid background, readable in glare. */
export default function FollowBar({info, after = null, noWay, onOpen, onStop}: FollowBarProps) {
    const {t} = useLang();
    const message: StringKey | null = noWay ? 'follow.noWay' : !info ? 'follow.waiting'
        : info.arrived ? 'follow.arrived' : info.waiting ? 'follow.waiting' : null;

    let main: ReactNode = null;
    let second: string | null = null;
    if (message === null && info) {
        const {step, next} = info;
        const walk = step.kind === 'walk';
        const arrive = t('follow.arrive');
        // a walk to the pin ends the route: say "Arrive", not "Walk to arrive"
        const name = walk ? (next ? format(t('follow.walkTo'), {x: stepName(next, t)}) : arrive.charAt(0).toUpperCase() + arrive.slice(1))
            : stepName(step, t);
        const grade = step.kind === 'ski' && step.grade !== null ? ` · ${step.est ? '≈' : ''}${Math.round(step.grade)}%` : '';
        const minutes = Math.max(1, Math.round(info.timeLeft / 60));
        main = (
            <span className="flex items-center gap-2">
                <StepIcon kind={step.kind}/>
                <span className="flex-1 min-w-0 truncate" title={name}>{name}</span>
                <span className="shrink-0 tabular-nums">{meters(info.distLeft)}{grade}</span>
                <span className="shrink-0 tabular-nums pl-2 text-[#c9d6ea]">{format(t('route.minutes'), {n: minutes})}</span>
            </span>
        );
        // on a walk, line 1 already names the next step: line 2 looks one further
        const then = walk ? (next ? after : null) : next;
        second = walk && !next ? null : format(t('follow.then'), {x: then ? stepName(then, t) : arrive});
    } else if (message) {
        main = <span className="block truncate">{t(message)}</span>;
    }

    return (
        <div data-testid="follow-bar" className="relative rounded-2xl bg-[#141a26] text-white shadow-lg">
            <button type="button" onClick={onOpen} className="block w-full text-left bg-transparent border-none text-white cursor-pointer rounded-2xl px-4 pt-3 pb-1 pr-16 min-h-[88px]">
                <span className="block text-[22px] leading-7 font-bold">{main}</span>
                <span className="block h-7 text-[17px] leading-7 text-[#c9d6ea] truncate">{second}</span>
            </button>
            <button type="button" onClick={onStop} aria-label={t('follow.stop')} title={t('follow.stop')}
                    className="absolute right-1 bottom-1 w-12 h-12 rounded-full bg-white/15 border-none cursor-pointer grid place-items-center">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
        </div>
    );
}
