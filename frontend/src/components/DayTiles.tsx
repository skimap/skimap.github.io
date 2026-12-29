import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import type {MyUpload} from '../day/client'
import {chipCounts, dayText, filterDays, NO_FILTER, resortsOf, seasonsOf, type DayFilter, type StatusFilter} from '../day/daysModel'
import {countKey, format, StringKey, useLang} from '../i18n'
import {Button} from '../ui/Button'
import {CheckIcon, MoreIcon} from '../ui/icons'
import {Marked} from '../ui/Marked'
import {useMark} from '../ui/useMark'
import TrackSketch from './TrackSketch'

const STATUS_KEY: Record<StatusFilter, StringKey> = {
    all: 'day.status.all', map: 'day.status.map', tonight: 'day.status.tonight', hidden: 'day.status.hidden',
};
const STATUSES: StatusFilter[] = ['all', 'map', 'tonight', 'hidden'];
const PILL: Record<MyUpload['status'], string> = {map: 'bg-accent-tint text-accent-text', tonight: 'bg-surface-2 text-warn', hidden: 'bg-surface-2 text-ink-2'};

/** Two columns on a phone; from 640 px as many 240 px columns as the window it sits in has room for (4 in the full window). */
export const DAY_GRID = 'grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3';

const FIELD = 'min-h-[44px] sm:min-h-[32px] px-3 rounded-btn bg-surface-2 text-ink placeholder:text-ink-2 text-callout border border-field-border min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';

/** Search, season, resort, status chips with counts, and the sort. The chips scroll sideways on a phone. */
export function DayFilters({filter, counts, seasons, resorts, onChange}: {
    filter: DayFilter; counts: Record<StatusFilter, number>; seasons: string[]; resorts: string[]; onChange: (f: DayFilter) => void;
}) {
    const chips = useRef<HTMLDivElement>(null);
    useMark(chips, filter.status);
    const {t} = useLang();
    const set = (o: Partial<DayFilter>) => onChange({...filter, ...o});
    return (
        <div data-testid="day-filters" className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
                <input type="search" value={filter.query} onChange={e => set({query: e.target.value})} placeholder={t('day.search')} aria-label={t('day.search')}
                       className={`${FIELD} flex-1 basis-[200px]`}/>
                <div className="flex flex-wrap gap-2 min-w-0 flex-1 basis-[240px]">
                    <select aria-label={t('day.season')} value={filter.season} onChange={e => set({season: e.target.value})} className={`${FIELD} min-w-[120px] flex-1`}>
                        <option value="">{t('day.seasonAll')}</option>
                        {seasons.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <select aria-label={t('day.resort')} value={filter.resort} onChange={e => set({resort: e.target.value})} className={`${FIELD} min-w-[120px] flex-1`}>
                        <option value="">{t('day.resortAll')}</option>
                        {resorts.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <select aria-label={t('day.sort')} value={filter.sort} onChange={e => set({sort: e.target.value as DayFilter['sort']})} className={`${FIELD} min-w-[120px] flex-1`}>
                        <option value="new">{t('day.sort.new')}</option>
                        <option value="old">{t('day.sort.old')}</option>
                    </select>
                </div>
            </div>
            <div ref={chips} role="group" aria-label={t('day.status')} className="relative isolate flex gap-2 overflow-x-auto sm:overflow-visible sm:flex-wrap -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
                {STATUSES.map(s => {
                    const on = filter.status === s;
                    return (
                        <button key={s} type="button" aria-pressed={on} onClick={() => set({status: s})}
                                className={`press-in relative shrink-0 min-h-[44px] sm:min-h-[32px] px-3 rounded-full text-callout font-semibold border-none cursor-pointer flex items-center gap-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${on ? 'text-on-accent' : 'text-ink'}`}>
                            <Marked on={on}/><span>{t(STATUS_KEY[s])}</span><span className={on ? 'text-on-accent' : 'text-ink-2'}>{counts[s]}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

interface TilesProps {
    days: MyUpload[];
    /** All days the person has, before filtering: tells "nothing added" from "nothing matches". */
    total: number;
    confirmId: string | null;
    /** The tile whose menu is open. */
    menuId: string | null;
    failedId?: string | null;
    onShow: (day: MyUpload) => void;
    onMenu: (id: string | null) => void;
    onHide: (id: string, hidden: boolean) => void;
    /** Whether the day is the person's own skiing (absent: the server does not know this). */
    onMine?: (id: string, mine: boolean) => void;
    onAsk: (id: string) => void;
    onDelete: (id: string) => void;
    onCancel: () => void;
}

/** A grid of days: 2 columns on a phone, 3 on a laptop, 4 from 1100 px. */
export function DayTiles(p: TilesProps) {
    const {t} = useLang();
    if (p.days.length === 0) {
        return <p data-testid="day-tiles-empty" className="m-0 text-subhead text-ink-2">{t(p.total === 0 ? 'day.mineEmpty' : 'day.noMatch')}</p>;
    }
    return (
        <ul data-testid="day-tiles" className={`list-none m-0 p-0 ${DAY_GRID}`}>
            {p.days.map(d => <DayTile key={d.id} day={d} {...p}/>)}
        </ul>
    );
}

function DayTile({day, ...p}: TilesProps & {day: MyUpload}) {
    const {t, lang} = useLang();
    const km = day.km.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-GB', {maximumFractionDigits: 1});
    const menu = p.menuId === day.id;
    const asking = p.confirmId === day.id;
    const hidden = day.status === 'hidden';
    const reported = hidden && day.reported === true;
    const trigger = useRef<HTMLButtonElement>(null);
    const menuEl = useRef<HTMLDivElement>(null);
    // The menu hangs from the button's right side; on a left-hand tile of a phone it would start off the screen.
    useLayoutEffect(() => {
        const el = menuEl.current;
        const edge = el?.closest('[data-testid="day-tiles"]')?.getBoundingClientRect().left;
        if (!menu || !el || edge === undefined) return;
        const over = edge - el.getBoundingClientRect().left;
        if (over > 0) el.style.right = `${-over}px`;
    }, [menu]);
    const question = useRef<HTMLDivElement>(null);
    // The question can open below the edge of the screen: bring it in, and let a screen reader land on it.
    useEffect(() => {
        if (!asking) return;
        question.current?.scrollIntoView?.({block: 'nearest'});
        question.current?.focus({preventScroll: true});
    }, [asking]);
    // The menu takes focus when it opens, so Esc is heard there and closes only the menu.
    useEffect(() => { if (menu) menuEl.current?.querySelector<HTMLElement>('[data-first-item]')?.focus(); }, [menu]);
    const item = 'w-full min-h-[44px] sm:min-h-[32px] px-3 text-left text-callout font-semibold bg-transparent border-none cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text active:bg-surface-2';
    return (
        <li data-testid="day-tile" className="relative flex flex-col bg-surface-2 rounded-tile min-w-0">
            <button type="button" onClick={() => p.onShow(day)}
                    className="flex flex-col gap-2 p-3 text-left bg-transparent border-none cursor-pointer text-ink rounded-tile min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
                <span className="block w-[calc(100%-36px)] aspect-[4/3] bg-surface rounded-sm overflow-hidden"><TrackSketch sketch={day.sketch} size={96}/></span>
                <span className="text-footnote text-ink-2">{dayText(day, lang)}</span>
                <span className="text-body font-semibold break-words hyphens-auto">{day.resort ?? t('day.preview')}</span>
                <span className="text-subhead text-ink-2">{format(t(countKey(day.parts, 'day.descentsOne', 'day.descentsN')), {n: day.parts})} · {format(t('day.km'), {km})}</span>
            </button>
            <span data-testid="day-tile-pill" className={`self-start mx-3 mb-3 px-2 rounded-full text-footnote font-semibold ${PILL[day.status]}`}>{t(reported ? 'day.status.reported' : STATUS_KEY[day.status])}</span>
            {day.mine === false && <p data-testid="day-tile-not-mine" className="m-0 mx-3 mb-3 text-footnote text-ink-2">{t('day.notMineNote')}</p>}
            {reported && <p data-testid="day-tile-reported" className="m-0 mx-3 mb-3 text-footnote text-ink-2">{t('day.reportedNote')}</p>}
            <div className="absolute top-1 right-1">
                <button type="button" ref={trigger} aria-label={t('day.menu')} aria-haspopup="menu" aria-expanded={menu} onClick={() => p.onMenu(menu ? null : day.id)}
                        className="w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center rounded-full bg-transparent border-none cursor-pointer text-ink-2 active:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text">
                    <MoreIcon size={20}/>
                </button>
                {menu && (
                    <>
                        <div className="fixed inset-0 z-10" aria-hidden="true" onClick={() => p.onMenu(null)}/>
                        <div role="menu" ref={menuEl} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); p.onMenu(null); trigger.current?.focus(); } }}
                             className="absolute right-0 top-full z-20 min-w-[200px] py-1 bg-surface text-ink rounded-btn shadow-control border border-separator">
                            {/* A reported day is the owner's to put back. */}
                            {!reported && <button type="button" role="menuitem" data-first-item className={item} onClick={() => { p.onMenu(null); p.onHide(day.id, !hidden); }}>{t(hidden ? 'day.showAgain' : 'day.hide')}</button>}
                            {p.onMine && day.mine !== undefined && <button type="button" role="menuitemcheckbox" aria-checked={!day.mine} data-testid="day-not-mine" className={`${item} flex items-center gap-2`}
                                onClick={() => { p.onMenu(null); p.onMine?.(day.id, !day.mine); }}><span className="flex-1">{t('day.notMine')}</span>{!day.mine && <CheckIcon size={18}/>}</button>}
                            <button type="button" role="menuitem" data-first-item={reported ? '' : undefined} className={`${item} text-danger`} onClick={() => { p.onMenu(null); p.onAsk(day.id); }}>{t('day.delete')}</button>
                        </div>
                    </>
                )}
            </div>
            {p.failedId === day.id && <p role="alert" className="m-0 mx-3 mb-3 text-subhead text-danger">{t('day.showFailed')}</p>}
            {asking && (
                <div role="alert" ref={question} tabIndex={-1} className="flex flex-col gap-2 mx-3 mb-3 outline-none">
                    <p className="m-0 text-subhead text-ink-2">{t('day.deleteConfirm')}</p>
                    <Button variant="destructive-confirm" small onClick={() => p.onDelete(day.id)}>{t('day.deleteYes')}</Button>
                    <Button variant="plain" small onClick={() => { p.onCancel(); trigger.current?.focus(); }}>{t('day.keep')}</Button>
                </div>
            )}
        </li>
    );
}

/** Fewer days are found at a glance, and on a phone the filters would push all but the first two off the screen. */
const FILTERS_FROM = 10;

/** Filters (with many days) and tiles over the person's days; before the first day only the hint. The filter is the list's own state. */
export function DaysList(p: Omit<TilesProps, 'days' | 'total'> & {days: MyUpload[]}) {
    const [chosen, setFilter] = useState<DayFilter>(NO_FILTER);
    const many = p.days.length >= FILTERS_FROM;
    const filter = many ? chosen : NO_FILTER; // days can be deleted under a filter
    return (
        <div data-testid="day-mine" className="flex flex-col gap-3">
            {many && <DayFilters filter={filter} counts={chipCounts(p.days, filter)} seasons={seasonsOf(p.days)} resorts={resortsOf(p.days)} onChange={setFilter}/>}
            <DayTiles {...p} days={filterDays(p.days, filter)} total={p.days.length}/>
        </div>
    );
}
