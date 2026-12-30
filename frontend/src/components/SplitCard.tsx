import type {ReactNode} from 'react'
import {format, STRINGS, useLang, type Lang, type StringKey} from '../i18n'
import {meetKey} from '../live/meetLogic'
import type {Meet} from '../live/client'
import type {SplitNews} from '../live/splitNews'
import {Button} from '../ui/Button'
import {IconEnd, IconHalf} from '../ui/IconAction'
import {ChevronIcon, FlagIcon, FlagOffIcon, RouteIcon, SplitIcon} from '../ui/icons'
import {kindKey} from './SplitWays'
import {whoText} from './SplitPickSheet'
import {useArmed} from './useArmed'
import {useBarHeight} from './useBarHeight'

/** The time of day, "14:22". */
export function clock(ms: number): string {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Both groups with when they are expected, who has not chosen, and whose news is old. Names are text nodes, never HTML. */
export function SplitRows({lang, news}: {lang: Lang; news: SplitNews}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    return (
        <>
            {news.groups.map(g => (
                <p key={g.way} data-testid={`split-${g.way}`} className="m-0 mt-1.5 flex justify-between gap-3 text-body">
                    <span className="min-w-0 break-words"><b>{t(kindKey[g.way])}</b> · {whoText(news, g.way, t)}</span>
                    <span className="shrink-0 tabular-nums">{g.there ? t('meet.there') : g.at === null ? '…' : format(t('split.at'), {time: clock(g.at)})}</span>
                </p>
            ))}
            {news.old.length > 0 && <p data-testid="split-old" className="m-0 mt-1.5 text-subhead text-ink-2">{format(t('split.old'), {names: news.old.map(o => format(t('split.oldOne'), {name: o.name, n: o.min})).join(', ')})}</p>}
            {news.waiting.length > 0 && <p className="m-0 mt-1.5 text-subhead text-ink-2">{format(t('split.waiting'), {names: news.waiting.join(', ')})}</p>}
        </>
    );
}

/** On the map once a way is chosen: over the guidance bar, or by itself with a button that starts the guidance again. */
export function SplitCard({place, news, onOpen, onRoute, onDone}: {place: string; news: SplitNews; onOpen: () => void; onRoute?: () => void; onDone: () => void}) {
    const {t, lang} = useLang();
    return (
        <section aria-label={t('meet.untitled')} data-testid="split-card" className="rounded-sheet bg-surface text-ink shadow-control px-4 py-2">
            <button type="button" onClick={onOpen} className="w-full min-h-[44px] flex items-center gap-2 text-left text-body font-bold active:opacity-70 rounded-btn focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text">
                <span className="shrink-0 flex"><FlagIcon size={18}/></span>
                <span className="flex-1 min-w-0 line-clamp-2 break-words">{news.allThere ? t('split.all') : place}</span>
                <span className="shrink-0 flex text-ink-2"><ChevronIcon size={18}/></span>
            </button>
            <div className="-mt-1 pb-1.5"><SplitRows lang={lang} news={news}/></div>
            {news.allThere ? <Button full className="mt-1 mb-1.5" onClick={onDone}>{t('split.done')}</Button>
                : onRoute && <Button variant="secondary" full className="mt-1 mb-1.5" onClick={onRoute}>{t('meet.routeMe')}</Button>}
        </section>
    );
}

/** The card's own place at the bottom of the map, where no guidance bar carries it. */
export function SplitBar({children, onHeight, bottom}: {children: ReactNode; onHeight: (px: number) => void; bottom?: string}) {
    const box = useBarHeight(true, onHeight);
    return (
        <div ref={box} className="absolute z-[1050] left-2 right-2 bottom-[calc(8px+env(safe-area-inset-bottom))] sm:left-auto sm:right-2 sm:bottom-8 sm:w-[380px]" style={bottom ? {bottom} : undefined}>{children}</div>
    );
}

/** In the friends window, in the place of the meeting point's card. The first tap on End asks, the second ends it. */
export function SplitMeetCard({lang, meet, news, by, onChoose, onClear}: {lang: Lang; meet: Meet; news: SplitNews; /** Whose idea it was, and when. */ by: string; onChoose?: () => void; onClear: () => void}) {
    const t = (k: StringKey) => STRINGS[lang][k];
    const {asking, tap} = useArmed(meetKey(meet), onClear), chosen = news.groups.some(g => g.mine);
    return (
        <div className="mt-3 p-3 rounded-tile border border-separator bg-surface" data-testid="split-meet-card">
            <div className="text-footnote font-semibold uppercase text-ink-2">{t('meet.here')}</div>
            <div className="mt-1 text-headline font-bold break-words">{meet.label || t('meet.untitled')}</div>
            <div className="mt-1 text-subhead text-ink-2 break-words">{by}</div>
            <SplitRows lang={lang} news={news}/>
            <div className="flex flex-wrap gap-2 mt-3">
                {onChoose && !asking && <IconHalf icon={chosen ? <RouteIcon/> : <SplitIcon/>} primary={!chosen} word={t(chosen ? 'split.change.word' : 'split.choose')} says={t(chosen ? 'split.change' : 'split.which')} onClick={onChoose}/>}
                <IconEnd icon={<FlagOffIcon/>} word={t('meet.clear.word')} says={t('meet.clear')} ask={t('meet.clearConfirm')} asking={asking} onClick={tap}/>
            </div>
        </div>
    );
}
