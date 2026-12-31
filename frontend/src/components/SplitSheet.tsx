import {format, STRINGS, useLang, type Lang, type StringKey} from '../i18n'
import type {WayKind} from '../live/client'
import type {Limit, SplitPlace} from '../live/split'
import type {SheetBox} from '../map/keepInView'
import {Button} from '../ui/Button'
import {FlagIcon} from '../ui/icons'
import {Segmented} from '../ui/Segmented'
import {SwitchRow} from '../ui/SwitchRow'
import BottomSheet from './BottomSheet'
import SplitWays, {gapText, minutes} from './SplitWays'
import {useBackClose} from './useBackClose'

export interface SplitBodyProps {
    lang: Lang;
    /** Null: none was found from here. */
    place: SplitPlace | null;
    /** Looking for one. */
    busy: boolean;
    /** One more ride first, for the harder way. */
    lap: boolean;
    onLap: (on: boolean) => void;
    limit: Limit;
    onLimit: (l: Limit) => void;
    /** Shows the next place; absent when there is only this one. */
    onOther?: () => void;
    look: WayKind | null;
    onLook: (way: WayKind | null) => void;
    /** "Where shall we meet?" instead. */
    onSuggest?: () => void;
}

/** A place where an easier and a harder way meet again. */
export function SplitBody(p: SplitBodyProps) {
    const t = (k: StringKey) => STRINGS[p.lang][k];
    const {place} = p;
    const ways = place && {easy: place.easy, hard: p.lap && place.lap ? place.lap.hard : place.hard};
    return (
        <>
            {place && ways ? <>
                <div className="flex items-center gap-2 min-h-[44px]">
                    <span className="shrink-0 flex"><FlagIcon size={20}/></span>
                    <span data-testid="split-place" className="flex-1 min-w-0 text-body font-semibold line-clamp-2 break-words">{format(t('meet.bottom'), {lift: place.lift})}</span>
                    {p.onOther && <Button variant="plain" small className="-mr-3 shrink-0" onClick={p.onOther}>{t('split.other')}</Button>}
                </div>
                <div className="mt-1"><SplitWays lang={p.lang} ways={ways} look={p.look} onLook={p.onLook}/></div>
                <p className="m-0 mt-2 text-subhead" aria-live="polite">{gapText(ways, t)}</p>
                {place.lap && <SwitchRow label={format(t('split.lap'), {lift: place.lap.lift})} checked={p.lap} onChange={p.onLap}
                                         detail={format(t('split.lapNote'), {a: minutes(place.lap.hard.total), b: minutes(place.hard.total)})}/>}
            </> : <p role="status" className="m-0 mt-2 text-body">{t(p.busy ? 'meet.suggesting' : p.limit === 'blue' ? 'split.noneBlue' : 'split.noneRed')}</p>}
            <div className="mt-2">
                <Segmented label={t('split.limit')} value={p.limit} onChange={p.onLimit} options={[{value: 'blue', label: t('split.blue')}, {value: 'red', label: t('split.red')}]}/>
            </div>
            {place && <p className="m-0 mt-2 text-footnote text-ink-2">{t('split.guess')}</p>}
            {!place && !p.busy && p.onSuggest && <Button variant="secondary" full className="mt-3" onClick={p.onSuggest}>{t('meet.suggest')}</Button>}
        </>
    );
}

/** "Split up and meet again": choose the place and send it to the group. */
export default function SplitSheet(p: Omit<SplitBodyProps, 'lang'> & {open: boolean; onClose: () => void; onSend: () => void; sending: boolean; onBox: (box: SheetBox | null) => void}) {
    const {t, lang} = useLang();
    useBackClose(p.open, p.onClose);
    return (
        <BottomSheet open={p.open} onClose={p.onClose} title={t('split.title')} onBox={p.onBox}
                     footer={p.place ? <Button full data-testid="split-send" disabled={p.sending} onClick={p.onSend}>{t('meet.send')}</Button> : undefined}>
            <SplitBody {...p} lang={lang}/>
        </BottomSheet>
    );
}
