import {useEffect, useRef, useState} from 'react'
import {format, Lang, STRINGS, StringKey, useLang} from '../i18n'
import {cleanName, type Meet, type Member} from '../live/client'
import {metres} from '../live/eta'
import {everyoneMin, memberEta, sortByEta} from '../live/meetLogic'
import type {SplitNews} from '../live/splitNews'
import type {LiveState} from '../live/session'
import {Button} from '../ui/Button'
import {IconEnd, IconHalf, IconTile} from '../ui/IconAction'
import {IdeaIcon, InviteIcon, LocateIcon, LocateOffIcon, PinIcon, SplitIcon} from '../ui/icons'
import {PrivacyLink} from '../ui/PrivacyLink'
import {decimal} from '../ui/num'
import {fieldClass} from '../ui/field'
import type {PastedLink} from '../route/links'
import Popover from '../ui/Popover'
import SidePanel from '../ui/SidePanel'
import BottomSheet from './BottomSheet'
import {openPasted} from './LinkSheet'
import {ConfirmingMeetCard, etaText} from './MeetCard'
import {SplitMeetCard} from './SplitCard'
import {useArmed} from './useArmed'
import {useBackClose} from './useBackClose'

export const MAX_NAME = 24;

type T = (k: StringKey) => string;

export function ageText(age: number, t: T): string {
    return age < 60 ? t('live.now') : format(t('live.minAgo'), {n: Math.floor(age / 60)});
}

/** Metres under a kilometre, else kilometres with one decimal (a comma in Hungarian). */
export function distanceText(metres: number, lang: Lang): string {
    if (metres < 1000) return `${Math.round(metres)} m`;
    return `${decimal(metres / 1000, 1, lang)} km`;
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
    /** Laptop: the invite is pasted right here and joined; takes the place of the button above. */
    onOpenLink?: (l: PastedLink) => void;
    /** Sets the meeting point where I am. Shown only while sharing. */
    onMeetHere?: () => void;
    /** Closes the sheet and takes the next tap on the map as the meeting point. */
    onMeetOnMap?: () => void;
    /** Looks for the place that everyone reaches soonest. Absent while no friend can be seen. */
    onSuggestMeet?: () => void;
    suggesting?: boolean;
    /** The shared meeting point; null or undefined when there is none. */
    meet?: Meet | null;
    onRouteMeetMe?: () => void;
    onClearMeet?: () => void;
    /** Looks for a place that an easier and a harder way lead to. */
    onSplit?: () => void;
    /** The group splits up on the way to the meeting point: who took which way. */
    split?: SplitNews | null;
    onChooseWay?: () => void;
}

/** "Or" and then a field for a pasted invite with Join. */
function InviteForm({lang, onOpenLink}: {lang: Lang; onOpenLink: (l: PastedLink) => void}) {
    const t: T = k => STRINGS[lang][k];
    const [text, setText] = useState('');
    const [invalid, setInvalid] = useState(false);
    const go = () => { if (!openPasted(text, onOpenLink)) setInvalid(true); };
    return (
        <>
            <div role="separator" className="flex items-center gap-3 mt-4 text-footnote text-ink-3">
                <span className="flex-1 border-t border-separator"/>
                <span>{t('live.or')}</span>
                <span className="flex-1 border-t border-separator"/>
            </div>
            <form className="mt-3" onSubmit={e => { e.preventDefault(); go(); }}>
                <label htmlFor="invite-input" className="block text-footnote font-semibold uppercase text-ink-2">{t('live.pasteInvite')}</label>
                <span className="mt-1 flex gap-2">
                    <input id="invite-input" type="text" value={text} onChange={e => { setText(e.target.value); setInvalid(false); }}
                           placeholder={t('link.placeholder')} inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false}
                           className={`${fieldClass} min-w-0 flex-1`}/>
                    <Button type="submit" variant="secondary" disabled={text.trim() === ''}>{t('live.join')}</Button>
                </span>
                {invalid && <p role="alert" className="m-0 mt-2 text-subhead text-danger">{t('link.invalid')}</p>}
            </form>
        </>
    );
}

/** The contents of the group sheet, below its title. Names are always text nodes, never HTML. */
export function GroupBody(p: GroupBodyProps) {
    const t: T = k => STRINGS[p.lang][k];
    const stop = useArmed('stop', p.onStop);
    const sharing = p.status === 'sharing' || p.status === 'offline';
    const notice: StringKey | null = p.error ?? (p.status === 'ended' ? 'live.ended' : p.status === 'full' ? 'live.full' : p.status === 'bad-name' ? 'live.badName' : null);
    if (!sharing) {
        return (
            <>
                <p className="m-0 mt-2 text-body">{t('live.explain')}</p>
                <p className="m-0 mt-1 text-subhead text-ink-2">{t('meet.hint')}</p>
                <p className="m-0 mt-1 text-subhead text-ink-2">{t('live.sharesMe')} {t('live.pauses')} <PrivacyLink/></p>
                <label className="flex flex-col gap-1 mt-3 text-footnote font-semibold uppercase text-ink-2">
                    {t('live.name')}
                    <input type="text" maxLength={MAX_NAME} value={p.name} onChange={e => p.onName(e.target.value)}
                           autoComplete="nickname" className={`${fieldClass} font-normal normal-case text-ink`}/>
                </label>
                {notice && <p role="alert" className="m-0 mt-2 text-subhead text-danger">{t(notice)}</p>}
                <Button full className="mt-3" disabled={p.starting || cleanName(p.name) === ''} onClick={p.onStart}
                        aria-describedby={cleanName(p.name) === '' ? 'live-need-name' : undefined}>
                    {t('live.start')}
                </Button>
                {cleanName(p.name) === '' && <p id="live-need-name" className="m-0 mt-2 text-subhead text-ink-3">{t('live.needName')}</p>}
                {p.onOpenLink
                    ? <InviteForm lang={p.lang} onOpenLink={p.onOpenLink}/>
                    : p.onPasteInvite && <Button variant="secondary" full className="mt-2" onClick={p.onPasteInvite}>{t('live.pasteInvite')}</Button>}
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
        const eta = meet && !p.split ? etaText(memberEta(m, meet, elapsed), p.lang) : '';
        const body = (
            <>
                <span className="flex-1 min-w-0 truncate text-body font-semibold">
                    {m.name}
                    {isMe && <span className="ml-2 text-footnote font-normal text-ink-2">{t('live.you')}</span>}
                </span>
                {eta !== '' && <span className="shrink-0 text-subhead tabular-nums text-ink-2">{eta}</span>}
                {d !== null && <span className="shrink-0 text-subhead tabular-nums text-ink-2">{distanceText(d, p.lang)}</span>}
                <span className="shrink-0 min-w-[72px] text-right text-subhead tabular-nums text-ink-2">{isMe ? '' : ageText(m.age + elapsed, t)}</span>
            </>
        );
        const cls = 'flex items-center gap-2 w-full min-h-[44px] text-left';
        return (
            <li key={m.id}>
                {m.lat !== null && m.lon !== null
                    ? <button type="button" onClick={() => p.onFly(m)} className={cls + ' px-0 bg-transparent text-ink active:opacity-70 rounded-btn focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text'}>{body}</button>
                    : <div className={cls}>{body}</div>}
            </li>
        );
    };
    return (
        <>
            {p.noPosition && <p role="alert" className="m-0 mt-2 text-subhead text-danger">{t('live.noPosition')}</p>}
            {meet && p.split && <SplitMeetCard lang={p.lang} meet={meet} news={p.split} onChoose={p.onChooseWay} onClear={p.onClearMeet ?? (() => {})}
                                               by={format(t('meet.setBy'), {name: p.members.find(m => m.id === meet.by)?.name ?? '?', ago: ageText(meet.age + elapsed, t)})}/>}
            {meet && !p.split && (
                <ConfirmingMeetCard lang={p.lang} meet={meet} setterName={p.members.find(m => m.id === meet.by)?.name ?? '?'}
                          ago={ageText(meet.age + elapsed, t)} everyoneMin={everyoneMin(p.members, meet, elapsed)}
                          onRouteMe={p.onRouteMeetMe} onClear={p.onClearMeet ?? (() => {})}/>
            )}
            <ul className="list-none m-0 mt-2 p-0 flex flex-col">
                {row(mine, true)}
                {others.map(m => row(m, false))}
            </ul>
            {rest.length === 0 && p.status === 'sharing' && <p role="status" data-testid="group-alone" className="m-0 mt-1 text-subhead text-ink-2">{t('live.alone')}</p>}
            {(p.onSuggestMeet || p.onMeetOnMap || p.onMeetHere || p.onSplit) && (
                <>
                    <h3 className="m-0 mt-3 text-footnote font-semibold uppercase text-ink-2">{t(meet ? 'meet.move' : 'meet.untitled')}</h3>
                    <div className="flex flex-wrap gap-2 mt-2">
                        {p.onSuggestMeet && <IconTile icon={<IdeaIcon size={24}/>} word={t(p.suggesting ? 'meet.suggesting.word' : 'meet.suggest.word')}
                                                      says={t(p.suggesting ? 'meet.suggesting' : 'meet.suggest')} disabled={p.suggesting} onClick={p.onSuggestMeet}/>}
                        {p.onMeetOnMap && <IconTile icon={<PinIcon size={24}/>} word={t('meet.onMap.word')} says={t('meet.onMap')} onClick={p.onMeetOnMap}/>}
                        {p.onMeetHere && <IconTile icon={<LocateIcon size={24}/>} word={t('meet.mine.word')} says={t('meet.mine')} onClick={p.onMeetHere}/>}
                        {p.onSplit && <IconTile icon={<SplitIcon size={24}/>} word={t('meet.split.word')} says={t('meet.split')} onClick={p.onSplit}/>}
                    </div>
                </>
            )}
            <div className="flex flex-wrap gap-2 mt-3">
                {!stop.asking && <IconHalf icon={<InviteIcon/>} word={t('live.invite.word')} says={t('live.invite')} primary={rest.length === 0} onClick={p.onInvite}/>}
                <IconEnd icon={<LocateOffIcon/>} word={t('live.stop.word')} says={t('live.stop')} ask={t('live.stopConfirm')} asking={stop.asking} onClick={stop.tap}/>
            </div>
            <p className="m-0 mt-2 text-subhead text-ink-2">{t('live.pauses')}</p>
        </>
    );
}

export interface JoinBodyProps {
    lang: Lang;
    name: string;
    onName: (v: string) => void;
}

/** The card an invite link opens. */
export function JoinBody(p: JoinBodyProps) {
    const t: T = k => STRINGS[p.lang][k];
    return (
        <>
            <p className="m-0 mt-2 text-body">{t('live.sharesMe')}</p>
            <p className="m-0 mt-1 text-subhead text-ink-2">{t('live.pauses')} <PrivacyLink/></p>
            <label className="flex flex-col gap-1 mt-3 text-footnote font-semibold uppercase text-ink-2">
                {t('live.name')}
                <input type="text" maxLength={MAX_NAME} value={p.name} onChange={e => p.onName(e.target.value)}
                       autoComplete="nickname" className={`${fieldClass} font-normal normal-case text-ink`}/>
            </label>
            {cleanName(p.name) === '' && <p id="join-need-name" className="m-0 mt-2 text-subhead text-ink-3">{t('live.needName')}</p>}
        </>
    );
}

/** Join, pinned at the bottom of the join card; cancelling is the header's Not now. */
export function JoinAction(p: {lang: Lang; name: string; resuming?: boolean; onJoin: () => void}) {
    const t: T = k => STRINGS[p.lang][k];
    const empty = cleanName(p.name) === '';
    return <Button full disabled={empty} onClick={p.onJoin} aria-describedby={empty ? 'join-need-name' : undefined}>{t(p.resuming ? 'live.resumeYes' : 'live.joinShare')}</Button>;
}

export interface GroupSheetProps {
    open: boolean;
    onClose: () => void;
    status: LiveState['status'];
    /** The name in use while sharing; the field's starting text otherwise. */
    sessionName: string;
    /** The name of the signed-in account: it goes in the field until the person types one. */
    suggested?: string | null;
    members: Member[];
    me: string;
    noPosition?: boolean;
    elapsed?: number;
    onStart: (name: string) => Promise<StringKey | null>;
    onInvite: () => void;
    onStop: () => void;
    onFly: (m: Member) => void;
    onPasteInvite?: () => void;
    onOpenLink?: (l: PastedLink) => void;
    onMeetHere?: () => void;
    onMeetOnMap?: () => void;
    /** Looks for the place that everyone reaches soonest. Absent while no friend can be seen. */
    onSuggestMeet?: () => void;
    suggesting?: boolean;
    /** The shared meeting point; null or undefined when there is none. */
    meet?: Meet | null;
    onRouteMeetMe?: () => void;
    onClearMeet?: () => void;
    onSplit?: () => void;
    split?: SplitNews | null;
    onChooseWay?: () => void;
    /** From 640 px: a popover under the Friends button, a right panel while sharing. */
    wide?: boolean;
    /** The Friends button's rect, for the popover. */
    anchor?: DOMRect | null;
    /** The right panel's width (chromeLayout's rightWidth). */
    rightWidth?: number;
    /** Friends on the map, for the panel's title. */
    count?: number;
}

export type GroupShell = 'popover' | 'panel' | 'sheet'

/** Where the group window shows. Starting to share flips popover to panel; the window stays open. */
export function groupShell(wide: boolean, sharing: boolean): GroupShell {
    return !wide ? 'sheet' : sharing ? 'panel' : 'popover';
}

/** Phone: a half-height card to start, a tall resizable sheet (down to its smallest stop) while sharing. */
export const groupSheetSize = (sharing: boolean): 'card' | 'resizable' => sharing ? 'resizable' : 'card';

/** The group sheet: start a group, or invite, see and stop while sharing. */
export default function GroupSheet(p: GroupSheetProps) {
    const {t, lang} = useLang();
    useBackClose(p.open, p.onClose);
    const [name, setName] = useState(p.sessionName);
    const typed = useRef(false);
    const suggested = p.suggested;
    useEffect(() => { if (suggested && !typed.current) setName(suggested); }, [suggested]);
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
    const shell = groupShell(!!p.wide, sharing);
    const close = () => p.onClose();
    const openLink = p.onOpenLink && ((l: PastedLink) => { p.onClose(); p.onOpenLink!(l); });
    const body = (
        <GroupBody lang={lang} status={p.status} name={sharing ? p.sessionName : name} members={p.members} me={p.me} noPosition={p.noPosition} elapsed={p.elapsed}
                   starting={starting} error={error} onName={v => { typed.current = true; setName(v); }} onStart={() => void start()}
                   onInvite={p.onInvite} onStop={p.onStop} onFly={p.onFly} onPasteInvite={p.onPasteInvite}
                   onOpenLink={shell === 'popover' ? openLink : undefined} onMeetHere={p.onMeetHere} onMeetOnMap={p.onMeetOnMap}
                   onSuggestMeet={p.onSuggestMeet} suggesting={p.suggesting}
                   meet={p.meet} onRouteMeetMe={p.onRouteMeetMe} onClearMeet={p.onClearMeet}
                   onSplit={p.onSplit} split={p.split} onChooseWay={p.onChooseWay}/>
    );
    if (shell === 'popover') return <Popover open={p.open} anchor={p.anchor ?? null} onClose={close} title={t('live.title')}>{body}</Popover>;
    if (shell === 'panel') {
        return <SidePanel open={p.open} side="right" onClose={close} width={p.rightWidth || 420}
                          title={(p.count ?? p.members.length) === 0 ? t('live.title') : format(t('live.sharingWith'), {n: p.count ?? p.members.length})}>{body}</SidePanel>;
    }
    return (
        <BottomSheet open={p.open} onClose={p.onClose} title={t('live.title')} size={groupSheetSize(sharing)} memory="group">
            {body}
        </BottomSheet>
    );
}

/** The invite link's card: pick a name, then join or not. */
export function JoinCard(p: {open: boolean; /** The group of the last visit, not an invitation. */ resuming?: boolean; name: string; onName: (v: string) => void; onJoin: () => void; onCancel: () => void}) {
    const {t, lang} = useLang();
    useBackClose(p.open, p.onCancel);
    return (
        <BottomSheet open={p.open} onClose={p.onCancel} kind="task" title={t(p.resuming ? 'live.resume' : 'live.joinTitle')} cancelLabel={t('live.notNow')}
                     footer={<JoinAction lang={lang} name={p.name} resuming={p.resuming} onJoin={p.onJoin}/>}>
            <JoinBody lang={lang} name={p.name} onName={p.onName}/>
        </BottomSheet>
    );
}
