import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {format, STRINGS, useLang, type Lang, type StringKey} from '../i18n'
import {DAY_END, DAY_START, MORNING, addDays, hhmm, localParts, localToDate} from '../sun/clock'
import {hourAt, snowLast24h} from '../sun/forecast'
import {weatherLine} from '../sun/hints'
import {sunDown} from '../sun/opening'
import {useSlot, type SlotStore} from '../sun/slot'
import {buttonClass} from '../ui/Button'
import {VerifiedIcon} from '../ui/icons'
import {decimal} from '../ui/num'
import {Segmented} from '../ui/Segmented'
import TimeSlider from './TimeSlider'
import type {SunModel} from './useSun'

// dayOptions is a plain function (no hook), so it reads the two words from the string table directly.
const STRINGS_DAY = {
    today: {hu: STRINGS.hu['sun.day.today'], en: STRINGS.en['sun.day.today']},
    tomorrow: {hu: STRINGS.hu['sun.day.tomorrow'], en: STRINGS.en['sun.day.tomorrow']},
};

/** Today, tomorrow and the day after tomorrow as a full weekday ("Sunday", "Vasárnap"). */
export function dayOptions(todayYmd: string, lang: Lang): { ymd: string; label: string }[] {
    const locale = lang === 'hu' ? 'hu-HU' : 'en-US';
    const weekday = new Intl.DateTimeFormat(locale, {weekday: 'long', timeZone: 'UTC'});
    const [y, m, d] = addDays(todayYmd, 2).split('-').map(Number);
    const name = weekday.format(new Date(Date.UTC(y, m - 1, d)));
    return [
        {ymd: todayYmd, label: STRINGS_DAY.today[lang]},
        {ymd: addDays(todayYmd, 1), label: STRINGS_DAY.tomorrow[lang]},
        {ymd: addDays(todayYmd, 2), label: name.slice(0, 1).toLocaleUpperCase(locale) + name.slice(1)},
    ];
}

/** The resort's today: the day buttons count from it. */
export function resortToday(model: Pick<SunModel, 'resort'>): string {
    return localParts(new Date(), model.resort?.tz ?? 'Europe/Budapest').ymd;
}

export function WeatherIcon({cloudy, dark = false}: { cloudy: boolean; dark?: boolean }) {
    if (dark && !cloudy) return <svg data-testid="moon" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-ink-2"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/></svg>;
    return cloudy
        ? <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-ink-2"><path d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.6 1.6A3.2 3.2 0 0 0 7 18z"/></svg>
        : <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-warn"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>;
}

/**
 * The weather in at most two lines, and after its last word the check of our own weather server (`onOwn`).
 * The finger-sized area is laid over the check without taking room. It hangs on the row (`relative`), because the
 * text cuts off what stands out of it. A text too long for two lines ends in "…", and then the check stands beside it.
 */
function WeatherText({text, onOwn}: { text: string; onOwn: (() => void) | null }) {
    const {t} = useLang();
    const el = useRef<HTMLSpanElement>(null);
    const [cut, setCut] = useState(false);
    const own = onOwn !== null;
    useLayoutEffect(() => {
        const e = el.current;
        if (!e || !own) return;
        // Once cut it stays so until the text changes: the check beside it makes the text narrower still.
        const look = () => setCut(was => was || e.scrollHeight > e.clientHeight + 1);
        look();
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(look) : null;
        ro?.observe(e);
        return () => ro?.disconnect();
    }, [own]);
    const check = onOwn && <button type="button" data-testid="sun-own-weather" onClick={onOwn}
                                   aria-label={t('sun.weather.own')} title={t('sun.weather.own')}
                                   className="shrink-0 inline-block align-[-3px] text-ok before:block before:absolute before:w-11 before:h-11 before:-ml-3.5 before:-mt-3.5">
        <VerifiedIcon size={16}/>
    </button>;
    const last = text.lastIndexOf(' ') + 1;
    return <>
        <span ref={el} className="line-clamp-2 min-w-0" title={text}>
            {check && !cut ? <>{text.slice(0, last)}<span className="whitespace-nowrap">{text.slice(last)} {check}</span></> : text}
        </span>
        {cut && <span className="self-end leading-none">{check}</span>}
    </>;
}

/** The time in figures: the one part of the panel that changes with every minute of a drag. */
function Clock({slot}: { slot: SlotStore }) {
    return <label htmlFor="sun-time" className="text-metric-sm font-bold tabular-nums">{useSlot(slot, s => hhmm(s.minutes))}</label>;
}

interface SunPanelProps { model: SunModel; covered: boolean; lang: Lang; onHeight: (px: number) => void; /** The check of our own weather server was tapped. */ onOwnWeather?: () => void; /** Phones: sit above the bottom bar instead of flush with the edge. */ raised?: boolean }

/** The time slider of Sun mode: a panel at the bottom on phones, bottom-right from 640 px. */
export default function SunPanel({model, covered, lang, onHeight, onOwnWeather, raised = false}: SunPanelProps) {
    const {t} = useLang();
    // The weather is by the hour, so a drag renders the panel once an hour.
    const ymd = useSlot(model.slot, s => s.ymd);
    const minutes = useSlot(model.slot, s => Math.floor(s.minutes / 60) * 60);
    const {resort} = model;
    const dark = useSlot(model.slot, s => resort !== null && sunDown(localToDate(resort.tz, s.ymd, s.minutes), resort) ? 1 : 0) === 1;
    const shown = model.available && !covered;
    const root = useRef<HTMLDivElement>(null);
    const latest = useRef(onHeight);
    latest.current = onHeight;
    useEffect(() => {
        const el = root.current;
        if (!shown || !el) return;
        const report = () => latest.current(Math.round(el.getBoundingClientRect().height));
        report();
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(report) : null;
        ro?.observe(el);
        return () => { ro?.disconnect(); latest.current(0); };
    }, [shown]);

    const days = dayOptions(resortToday(model), lang);
    if (!shown) return null;

    // An area without sun data yet still has the weather, so the time controls stay.
    const soon = model.status === 'nosun';
    const ready = (model.status === 'ready' && model.block !== null) || soon;
    const shownNumber = (v: string | number) => typeof v === 'number' && !Number.isInteger(v) ? decimal(v, 1, lang) : v;
    const msg = (m: { key: StringKey; params?: Record<string, string | number> }) =>
        format(t(m.key), Object.fromEntries(Object.entries(m.params ?? {}).map(([k, v]) => [k, shownNumber(v)])));
    const hour = hourAt(model.forecast, ymd, minutes);
    const weather = weatherLine(hour, snowLast24h(model.forecast, ymd, minutes), model.source, model.ageMs, dark);
    const weatherText = weather.map(msg).join(' · ');
    // Our own server made this forecast; the free service's has no mark, and neither has "No forecast".
    const ownWeather = model.forecast?.own === true && model.source !== 'none' && hour !== null;
    const cloudy = model.source !== 'none' && hour?.cloud != null && hour.cloud > 80;

    // "Now" can be in the night; another day is then shown in the morning.
    const pickDay = (day: string) => {
        const {minutes: at} = model.slot.get();
        model.setSlot(day, day === ymd || (at >= DAY_START && at <= DAY_END) ? at : MORNING);
    };

    return (
        <div ref={root} data-testid="sun-panel"
             className={`absolute z-[1000] left-0 right-0 ${raised ? 'bottom-[calc(56px+env(safe-area-inset-bottom))] pb-[10px]' : 'bottom-0 pb-[calc(10px+env(safe-area-inset-bottom))]'} bg-surface text-ink rounded-t-sheet shadow-sheet
                        px-4 pt-3 flex flex-col gap-1.5
                        sm:left-auto sm:right-2 sm:bottom-8 sm:max-[820px]:bottom-[92px] sm:[@media(max-height:480px)]:gap-0 sm:w-[360px] sm:rounded-sheet sm:pb-3 sm:shadow-control`}>
            {ready ? <>
                <div data-testid="sun-weather" className="relative flex items-center gap-2 text-footnote text-ink-2 min-h-5">
                    <WeatherIcon cloudy={cloudy} dark={dark}/>
                    <WeatherText key={weatherText} text={weatherText} onOwn={ownWeather ? onOwnWeather ?? (() => {}) : null}/>
                </div>
                {soon && <p data-testid="sun-soon" className="m-0 text-footnote text-ink-2">{t('sun.soon')}</p>}
                <div className="flex items-center justify-between">
                    <Clock slot={model.slot}/>
                    <button type="button" data-testid="sun-now" onClick={() => model.now()}
                            className={buttonClass('secondary', {small: true}) + ' min-h-11'}>{t('sun.now')}</button>
                </div>
                <TimeSlider slot={model.slot} label={t('sun.time')} onChange={to => model.setSlot(model.slot.get().ymd, to)}/>
                <div data-testid="sun-days">
                    <Segmented truncate label={t('sun.day')} value={ymd} onChange={pickDay}
                               options={days.map(d => ({value: d.ymd, label: d.label}))}/>
                </div>
            </> : (
                <p data-testid="sun-weather" className="m-0 min-h-11 flex items-center text-subhead text-ink-2">
                    {model.status === 'nodata' ? t('sun.noData') : t('sun.loading')}
                </p>
            )}
        </div>
    );
}
