import {useEffect, useState} from 'react'
import {format, Lang, STRINGS} from '../i18n'
import type {Meet} from '../live/client'
import {CLEAR_CONFIRM_MS, armed, expire, tapClear} from '../live/clearConfirm'
import {meetKey, type EtaView} from '../live/meetLogic'

const BUTTON = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#1d73d8] text-white';
const QUIET = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#eef1f6] text-[#141a26]';
const DANGER = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#c62828] text-white';

/** How far a member is from the meeting point, in words. Empty when nothing is known. */
export function etaText(v: EtaView, lang: Lang): string {
    const t = STRINGS[lang];
    switch (v.kind) {
        case 'there': return t['meet.there'];
        case 'min': return format(t['route.minutes'], {n: v.min});
        case 'away': {
            const km = (v.metres / 1000).toFixed(1);
            return format(t['meet.away'], {km: lang === 'hu' ? km.replace('.', ',') : km});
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
        <div className="mt-3 p-3 rounded-xl border border-[#c9cfda] bg-white" data-testid="meet-card">
            <div className="text-[13px] font-semibold uppercase tracking-wide text-[#4a5263]">{t['meet.here']}</div>
            <div className="mt-1 text-[17px] font-bold break-words">{p.meet.label || t['meet.untitled']}</div>
            <div className="mt-1 text-sm text-[#4a5263] break-words">{format(t['meet.setBy'], {name: p.setterName, ago: p.ago})}</div>
            {p.everyoneMin !== null && (
                <div className="mt-1 text-sm font-semibold">{format(t['meet.everyone'], {min: p.everyoneMin})}</div>
            )}
            <div className="flex gap-2 mt-3">
                {p.onRouteMe && <button type="button" className={BUTTON + ' flex-1'} onClick={p.onRouteMe}>{t['meet.routeMe']}</button>}
                <button type="button" className={(p.confirming ? DANGER : QUIET) + ' flex-1'} onClick={p.onClear}>{t[p.confirming ? 'meet.clearConfirm' : 'meet.clear']}</button>
            </div>
        </div>
    );
}

/** MeetCard with the two-step Clear: the first tap asks, the second clears; it reverts after 4 s. */
export function ConfirmingMeetCard(p: Omit<Parameters<typeof MeetCard>[0], 'confirming'>) {
    const key = meetKey(p.meet);
    const [state, setState] = useState<string | null>(null);
    const on = armed(state, key);
    useEffect(() => {
        if (!on) return;
        const id = setTimeout(() => setState(expire()), CLEAR_CONFIRM_MS);
        return () => clearTimeout(id);
    }, [on, key]);
    const tap = () => {
        const r = tapClear(on ? state : null, key);
        setState(r.state);
        if (r.clear) p.onClear();
    };
    return <MeetCard {...p} confirming={on} onClear={tap}/>;
}
