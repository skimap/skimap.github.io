import {format, Lang, STRINGS} from '../i18n'
import type {Meet} from '../live/client'
import {meetKey, type EtaView} from '../live/meetLogic'
import {decimal} from '../ui/num'
import {IconEnd, IconHalf} from '../ui/IconAction'
import {FlagOffIcon, RouteIcon} from '../ui/icons'
import {useArmed} from './useArmed'

/** How far a member is from the meeting point, in words. Empty when nothing is known. */
export function etaText(v: EtaView, lang: Lang): string {
    const t = STRINGS[lang];
    switch (v.kind) {
        case 'there': return t['meet.there'];
        case 'min': return format(t['route.minutes'], {n: v.min});
        case 'away': {
            return format(t['meet.away'], {km: decimal(v.metres / 1000, 1, lang)});
        }
        case 'unknown': return '';
    }
}

/** The meeting point at the top of the group sheet. Texts are always text nodes, never HTML. */
export function MeetCard(p: {
    lang: Lang; meet: Meet; setterName: string; ago: string; everyoneMin: number | null;
    onRouteMe?: () => void; onClear: () => void;
    /** The next tap clears for everyone; the button says so. */
    confirming?: boolean;
}) {
    const t = STRINGS[p.lang];
    return (
        <div className="mt-3 p-3 rounded-tile border border-separator bg-surface" data-testid="meet-card">
            <div className="text-footnote font-semibold uppercase text-ink-2">{t['meet.here']}</div>
            <div className="mt-1 text-headline font-bold break-words">{p.meet.label || t['meet.untitled']}</div>
            <div className="mt-1 text-subhead text-ink-2 break-words">{format(t['meet.setBy'], {name: p.setterName, ago: p.ago})}</div>
            {p.everyoneMin !== null && (
                <div className="mt-1 text-subhead font-semibold">{format(t['meet.everyone'], {min: p.everyoneMin})}</div>
            )}
            <div className="flex flex-wrap gap-2 mt-3">
                {p.onRouteMe && !p.confirming && <IconHalf icon={<RouteIcon/>} word={t['meet.routeMe.word']} says={t['meet.routeMe']} onClick={p.onRouteMe}/>}
                <IconEnd icon={<FlagOffIcon/>} word={t['meet.clear.word']} says={t['meet.clear']} ask={t['meet.clearConfirm']} asking={!!p.confirming} onClick={p.onClear}/>
            </div>
        </div>
    );
}

/** MeetCard with the two-step Clear: the first tap asks, the second clears; it reverts after 4 s. */
export function ConfirmingMeetCard(p: Omit<Parameters<typeof MeetCard>[0], 'confirming'>) {
    const {asking, tap} = useArmed(meetKey(p.meet), p.onClear);
    return <MeetCard {...p} confirming={asking} onClear={tap}/>;
}
