import type {ReactNode} from 'react'
import {clock} from '../route/plan'
import {format, StringKey, useLang, type Lang} from '../i18n'
import type {BarInfo} from '../route/follow'
import type {Step} from '../route/graph'
import {CupIcon, StopIcon} from '../ui/icons'
import {decimal} from '../ui/num'
import {stepName} from './RouteSheet'

interface FollowBarProps {
    /** null: no route from here right now. */
    info: BarInfo | null;
    /** The step after the next one, for line 2 while walking. */
    after?: Step | null;
    /** What the stop at the end of this step is called, when there is one. */
    stop?: string | null;
    noWay: boolean;
    /** Tap the bar: open the route sheet. */
    onOpen: () => void;
    onStop: () => void;
}

const meters = (m: number, lang: Lang) => m >= 1000 ? `${decimal(m / 1000, 1, lang)} km` : `${Math.max(0, Math.round(m / 10) * 10)} m`;

function StepIcon({kind, down}: {kind: Step['kind']; down?: boolean}) {
    return (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"
             strokeLinejoin="round" aria-hidden="true" className="shrink-0" data-kind={kind}>
            {(kind === 'ski' || down) && <path d="M12 4v16M6 14l6 6 6-6"/>}
            {kind === 'lift' && !down && <path d="M12 20V4M6 10l6-6 6 6"/>}
            {kind === 'walk' && <><circle cx="13" cy="4.5" r="1.8"/><path d="M12 8l-2 5 3 3v5M12 8l3 3 3 1M10 13l-3 5"/></>}
        </svg>
    );
}

/** The two-line bar shown while following a route: big type on a solid background, readable in glare. */
export default function FollowBar({info, after = null, stop = null, noWay, onOpen, onStop}: FollowBarProps) {
    const {t, lang} = useLang();
    const message: StringKey | null = noWay ? 'follow.noWay' : !info ? 'follow.waiting'
        : info.arrived ? 'follow.arrived' : info.waiting && !info.rest ? 'follow.waiting' : null;

    let main: ReactNode = null;
    let second: ReactNode = null;
    if (message === null && info?.rest) {
        const {step, next, rest} = info;
        const then = step.kind !== 'walk' ? stepName(step, t) : next ? format(t('follow.walkTo'), {x: stepName(next, t)}) : t('follow.arrive');
        main = (
            <span className="flex items-center gap-2">
                <CupIcon size={26}/>
                <span className="flex-1 min-w-0 line-clamp-2 leading-tight">{t('route.break')}</span>
                <span className="shrink-0 tabular-nums">{format(t('route.minutes'), {n: Math.ceil(rest.left / 60)})}</span>
            </span>
        );
        second = <span className="block line-clamp-2 break-words">{format(t('follow.until'), {time: clock(new Date(rest.until))})} · {format(t('follow.then'), {x: then})}</span>;
    } else if (message === null && info) {
        const {step, next} = info;
        const walk = step.kind === 'walk';
        const arrive = t('follow.arrive');
        // a walk to the pin ends the route: say "Arrive", not "Walk to arrive"
        const name = walk && stop ? format(t('follow.walkTo'), {x: stop}) : walk ? (next ? format(t('follow.walkTo'), {x: stepName(next, t)}) : arrive.charAt(0).toUpperCase() + arrive.slice(1))
            : stepName(step, t);
        const grade = step.kind === 'ski' && step.grade !== null ? `${step.est ? '≈' : ''}${Math.round(step.grade)}% · ` : '';
        const minutes = Math.max(1, Math.round(info.timeLeft / 60));
        // line 1 keeps the name readable on a phone: icon, name, distance. The small numbers go on line 2.
        main = (
            <span className="flex items-center gap-2">
                <StepIcon kind={step.kind} down={step.down}/>
                <span className="flex-1 min-w-0 line-clamp-2 break-words leading-tight" title={name}>{name}</span>
                <span className="shrink-0 tabular-nums">{meters(info.distLeft, lang)}</span>
            </span>
        );
        // on a walk, line 1 already names the next step: line 2 looks one further
        const then = walk ? (next ? after : null) : next;
        let thenText: string | null = null;
        if (stop) thenText = walk ? (next && next.kind !== 'walk' ? format(t('follow.then'), {x: stepName(next, t)}) : null) : format(t('follow.thenStop'), {x: stop});
        else if (!(walk && !next)) {
            // an upcoming walk reads "Walk to <the step after it>"
            const x = !then ? arrive
                : then.kind === 'walk' ? (!walk && after ? format(t('follow.walkTo'), {x: stepName(after, t)}) : arrive)
                : stepName(then, t);
            thenText = format(t('follow.then'), {x});
        }
        second = (
            <span className="flex items-center gap-2">
                <span className="flex-1 min-w-0 line-clamp-2 break-words">{thenText}</span>
                <span className="shrink-0 tabular-nums">{grade}{format(t('route.minutes'), {n: minutes})}</span>
            </span>
        );
    } else if (message) {
        main = <span className="block truncate">{t(message)}</span>;
    }

    const ring = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-on-live';
    return (
        <div data-testid="follow-bar" className="relative rounded-sheet bg-live text-on-live shadow-control">
            <button type="button" onClick={onOpen}
                    className={`block w-full text-left bg-transparent border-none text-on-live cursor-pointer rounded-sheet px-4 pt-3 pb-1 pr-16 min-h-[88px] active:opacity-80 ${ring}`}>
                <span className="block text-metric-sm font-bold">{main}</span>
                <span className="block min-h-7 text-body text-on-live-2">{second}</span>
            </button>
            <button type="button" onClick={onStop} aria-label={t('follow.stop')} title={t('follow.stop')}
                    className={`press absolute right-1 bottom-1 w-12 h-12 rounded-full bg-[color-mix(in_srgb,var(--on-live)_15%,transparent)] border-none cursor-pointer grid place-items-center text-on-live active:bg-[color-mix(in_srgb,var(--on-live)_30%,transparent)] ${ring}`}>
                <StopIcon size={20}/>
            </button>
        </div>
    );
}
