import {useEffect, useState} from 'react'
import {format, Lang, STRINGS, StringKey, useLang} from '../i18n'
import type {Meet, Member} from '../live/client'
import {metres} from '../live/eta'
import {everyoneMin, memberEta, sortByEta} from '../live/meetLogic'
import type {LiveState} from '../live/session'
import BottomSheet from './BottomSheet'
import {ConfirmingMeetCard, etaText} from './MeetCard'
import {useBackClose} from './useBackClose'

const BUTTON = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#1d73d8] text-white disabled:opacity-50 disabled:cursor-default';
const QUIET = 'min-h-11 px-4 rounded-xl border-none text-[15px] font-semibold cursor-pointer bg-[#eef1f6] text-[#141a26]';
const FIELD = 'min-h-11 px-3 rounded-xl border border-[#c9cfda] bg-white text-[16px] min-w-0';
export const MAX_NAME = 24;

type T = (k: StringKey) => string;

export function ageText(age: number, t: T): string {
    return age < 60 ? t('live.now') : format(t('live.minAgo'), {n: Math.floor(age / 60)});
}

/** Metres under a kilometre, else kilometres with one decimal (a comma in Hungarian). */
export function distanceText(metres: number, lang: Lang): string {
    if (metres < 1000) return `${Math.round(metres)} m`;
    const km = (metres / 1000).toFixed(1);
    return `${lang === 'hu' ? km.replace('.', ',') : km} km`;
}

function metresBetween(a: Member, b: Member): number | null {
    if (a.lat === null || a.lon === null || b.lat === null || b.lon === null) return null;
    return metres([a.lat, a.lon], [b.lat, b.lon]);
}

export interface GroupBodyProps {
    lang: Lang;
    status: LiveState['status'];
    /** The name typed for a new group, or the one in use while sharing. */
    name: string;
    members: Member[];
    /** My member id. */
    me: string;
    /** My position is not going out. */
    noPosition?: boolean;
    /** Seconds since `members` arrived: their ages are as of then. */
    elapsed?: number;
    starting: boolean;
    /** Why starting failed. */
    error: StringKey | null;
    onName: (v: string) => void;
    onStart: () => void;
    onInvite: () => void;
    onStop: () => void;
    onFly: (m: Member) => void;
    /** Opens the links sheet, where an invite can be pasted. Shown only when starting a group. */
    onPasteInvite?: () => void;
    /** The shared meeting point; null or undefined when there is none. */
    meet?: Meet | null;
    onRouteMeetMe?: () => void;
    onClearMeet?: () => void;
}

/** The contents of the group sheet, below its title. Names are always text nodes, never HTML. */
export function GroupBody(p: GroupBodyProps) {
    const t: T = k => STRINGS[p.lang][k];
    const sharing = p.status === 'sharing' || p.status === 'offline';
    const notice: StringKey | null = p.error ?? (p.status === 'ended' ? 'live.ended' : p.status === 'full' ? 'live.full' : null);
    if (!sharing) {
        return (
            <>
                <p className="m-0 mt-2 text-[15px]">{t('live.explain')}</p>
                <p className="m-0 mt-1 text-sm text-[#4a5263]">{t('live.pauses')}</p>
                <label className="flex flex-col gap-1 mt-3 text-[13px] font-semibold uppercase tracking-wide text-[#4a5263]">
                    {t('live.name')}
                    <input type="text" maxLength={MAX_NAME} value={p.name} onChange={e => p.onName(e.target.value)}
                           autoComplete="nickname" className={FIELD + ' font-normal normal-case tracking-normal text-[#141a26]'}/>
                </label>
                {notice && <p role="alert" className="m-0 mt-2 text-sm text-[#b3261e]">{t(notice)}</p>}
                <button type="button" className={BUTTON + ' mt-3 w-full'} disabled={p.starting || p.name.trim() === ''} onClick={p.onStart}>
                    {t('live.start')}
                </button>
                {p.onPasteInvite && <button type="button" className={QUIET + ' mt-2 w-full'} onClick={p.onPasteInvite}>{t('live.pasteInvite')}</button>}
            </>
        );
    }
    const mine = p.members.find(m => m.id === p.me)
        ?? {id: p.me, name: p.name, lat: null, lon: null, acc: null, age: 0, eta: null};
    const elapsed = p.elapsed ?? 0;
    const meet = p.meet ?? null;
    const rest = p.members.filter(m => m.id !== p.me);
    const others = meet ? sortByEta(rest, meet, elapsed) : rest.sort((a, b) => a.age - b.age);
    const row = (m: Member, isMe: boolean) => {
        const d = isMe || meet ? null : metresBetween(mine, m);
        const eta = meet ? etaText(memberEta(m, meet, elapsed), p.lang) : '';
        const body = (
            <>
                <span className="flex-1 min-w-0 truncate text-[15px] font-semibold">
                    {m.name}
                    {isMe && <span className="ml-2 text-[13px] font-normal text-[#4a5263]">{t('live.you')}</span>}
                </span>
                {eta !== '' && <span className="shrink-0 text-sm tabular-nums text-[#4a5263]">{eta}</span>}
                {d !== null && <span className="shrink-0 text-sm tabular-nums text-[#4a5263]">{distanceText(d, p.lang)}</span>}
                <span className="shrink-0 w-[72px] text-right text-sm tabular-nums text-[#4a5263]">{isMe ? '' : ageText(m.age + elapsed, t)}</span>
            </>
        );
        const cls = 'flex items-center gap-2 w-full min-h-11 text-left';
        return (
            <li key={m.id}>
                {m.lat !== null && m.lon !== null
                    ? <button type="button" onClick={() => p.onFly(m)} className={cls + ' px-0 bg-transparent border-none cursor-pointer text-[#141a26]'}>{body}</button>
                    : <div className={cls}>{body}</div>}
            </li>
        );
    };
    return (
        <>
            {p.noPosition && <p role="alert" className="m-0 mt-2 text-sm text-[#b3261e]">{t('live.noPosition')}</p>}
            {meet && (
                <ConfirmingMeetCard lang={p.lang} meet={meet} setterName={p.members.find(m => m.id === meet.by)?.name ?? '?'}
                          ago={ageText(meet.age + elapsed, t)} everyoneMin={everyoneMin(p.members, meet, elapsed)}
                          onRouteMe={p.onRouteMeetMe} onClear={p.onClearMeet ?? (() => {})}/>
            )}
            <div className="flex gap-2 mt-3">
                <button type="button" className={BUTTON + ' flex-1'} onClick={p.onInvite}>{t('live.invite')}</button>
            </div>
            <ul className="list-none m-0 mt-2 p-0 flex flex-col">
                {row(mine, true)}
                {others.map(m => row(m, false))}
            </ul>
            <p className="m-0 mt-2 text-sm text-[#4a5263]">{t('live.pauses')}</p>
            <button type="button" className={QUIET + ' mt-3 w-full'} onClick={p.onStop}>{t('live.stop')}</button>
        </>
    );
}

export interface JoinBodyProps {
    lang: Lang;
    name: string;
    onName: (v: string) => void;
    onJoin: () => void;
    onCancel: () => void;
}

/** The card an invite link opens. */
export function JoinBody(p: JoinBodyProps) {
    const t: T = k => STRINGS[p.lang][k];
    return (
        <>
            <h2 className="text-xl font-bold m-0 pr-12">{t('live.joinTitle')}</h2>
            <p className="m-0 mt-2 text-sm text-[#4a5263]">{t('live.explain')} {t('live.pauses')}</p>
            <label className="flex flex-col gap-1 mt-3 text-[13px] font-semibold uppercase tracking-wide text-[#4a5263]">
                {t('live.name')}
                <input type="text" maxLength={MAX_NAME} value={p.name} onChange={e => p.onName(e.target.value)}
                       autoComplete="nickname" className={FIELD + ' font-normal normal-case tracking-normal text-[#141a26]'}/>
            </label>
            <div className="flex gap-2 mt-3">
                <button type="button" className={BUTTON + ' flex-1'} disabled={p.name.trim() === ''} onClick={p.onJoin}>{t('live.join')}</button>
                <button type="button" className={QUIET + ' flex-1'} onClick={p.onCancel}>{t('live.notNow')}</button>
            </div>
        </>
    );
}

export interface GroupSheetProps {
    open: boolean;
    onClose: () => void;
    status: LiveState['status'];
    /** The name in use while sharing; the field's starting text otherwise. */
    sessionName: string;
    members: Member[];
    me: string;
    noPosition?: boolean;
    elapsed?: number;
    onStart: (name: string) => Promise<StringKey | null>;
    onInvite: () => void;
    onStop: () => void;
    onFly: (m: Member) => void;
    onPasteInvite?: () => void;
    /** The shared meeting point; null or undefined when there is none. */
    meet?: Meet | null;
    onRouteMeetMe?: () => void;
    onClearMeet?: () => void;
}

/** The group sheet: start a group, or invite, see and stop while sharing. */
export default function GroupSheet(p: GroupSheetProps) {
    const {t, lang} = useLang();
    useBackClose(p.open, p.onClose);
    const [name, setName] = useState(p.sessionName);
    const [starting, setStarting] = useState(false);
    const [error, setError] = useState<StringKey | null>(null);
    useEffect(() => { if (p.open) setError(null); }, [p.open]);
    const start = async () => {
        setStarting(true);
        setError(null);
        const failed = await p.onStart(name.trim());
        setStarting(false);
        setError(failed);
    };
    const sharing = p.status === 'sharing' || p.status === 'offline';
    return (
        <BottomSheet open={p.open} onClose={p.onClose} label={t('live.title')}>
            <h2 className="text-xl font-bold m-0 pr-12">{t('live.title')}</h2>
            <GroupBody lang={lang} status={p.status} name={sharing ? p.sessionName : name} members={p.members} me={p.me} noPosition={p.noPosition} elapsed={p.elapsed}
                       starting={starting} error={error} onName={setName} onStart={() => void start()}
                       onInvite={p.onInvite} onStop={p.onStop} onFly={p.onFly} onPasteInvite={p.onPasteInvite}
                       meet={p.meet} onRouteMeetMe={p.onRouteMeetMe} onClearMeet={p.onClearMeet}/>
        </BottomSheet>
    );
}

/** The invite link's card: pick a name, then join or not. */
export function JoinCard(p: {open: boolean; name: string; onName: (v: string) => void; onJoin: () => void; onCancel: () => void}) {
    const {t, lang} = useLang();
    useBackClose(p.open, p.onCancel);
    return (
        <BottomSheet open={p.open} onClose={p.onCancel} label={t('live.joinTitle')}>
            <JoinBody lang={lang} name={p.name} onName={p.onName} onJoin={p.onJoin} onCancel={p.onCancel}/>
        </BottomSheet>
    );
}
