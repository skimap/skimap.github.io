import {useEffect, useRef} from 'react'
import {format, STRINGS, useLang, type Lang, type StringKey} from '../i18n'
import {DAY_END, DAY_START, STEP, addDays, hhmm, localParts} from '../sun/clock'
import {hourAt, snowLast24h} from '../sun/forecast'
import {weatherLine} from '../sun/hints'
import type {SunModel} from './useSun'

// dayOptions is a plain function (no hook), so it reads the two words from the string table directly.
const STRINGS_DAY = {
    today: {hu: STRINGS.hu['sun.day.today'], en: STRINGS.en['sun.day.today']},
    tomorrow: {hu: STRINGS.hu['sun.day.tomorrow'], en: STRINGS.en['sun.day.tomorrow']},
};

/** Today, tomorrow and the day after as a short weekday. */
export function dayOptions(todayYmd: string, lang: Lang): { ymd: string; label: string }[] {
    const weekday = new Intl.DateTimeFormat(lang === 'hu' ? 'hu-HU' : 'en-US', {weekday: 'short', timeZone: 'UTC'});
    const [y, m, d] = addDays(todayYmd, 2).split('-').map(Number);
    return [
        {ymd: todayYmd, label: STRINGS_DAY.today[lang]},
        {ymd: addDays(todayYmd, 1), label: STRINGS_DAY.tomorrow[lang]},
        {ymd: addDays(todayYmd, 2), label: weekday.format(new Date(Date.UTC(y, m - 1, d)))},
    ];
}

/** The resort's today: the day buttons count from it. */
export function resortToday(model: Pick<SunModel, 'resort'>): string {
    return localParts(new Date(), model.resort?.tz ?? 'Europe/Budapest').ymd;
}

export function WeatherIcon({cloudy}: { cloudy: boolean }) {
    return cloudy
        ? <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#4a5263" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.6 1.6A3.2 3.2 0 0 0 7 18z"/></svg>
        : <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#c9861f" strokeWidth="2" strokeLinecap="round" className="shrink-0"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>;
}

interface SunPanelProps { model: SunModel; covered: boolean; lang: Lang; onHeight: (px: number) => void }

/** The time slider of Sun mode: a panel at the bottom on phones, bottom-right from 640 px. */
export default function SunPanel({model, covered, lang, onHeight}: SunPanelProps) {
    const {t} = useLang();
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

    const ready = model.status === 'ready' && model.block !== null;
    const msg = (m: { key: StringKey; params?: Record<string, string | number> }) => format(t(m.key), m.params ?? {});
    const hour = hourAt(model.forecast, model.ymd, model.minutes);
    const weather = weatherLine(hour, snowLast24h(model.forecast, model.ymd, model.minutes), model.source, model.ageMs);
    const weatherText = weather.map(msg).join(' · ');
    const cloudy = model.source !== 'none' && hour?.cloud != null && hour.cloud > 80;

    return (
        <div ref={root} data-testid="sun-panel"
             className="absolute z-[1000] left-0 right-0 bottom-0 bg-white text-[#141a26] rounded-t-2xl shadow-[0_-2px_12px_rgba(20,26,38,.16)]
                        px-4 pt-3 pb-[calc(10px+env(safe-area-inset-bottom))] flex flex-col gap-1.5
                        sm:left-auto sm:right-2 sm:bottom-8 sm:w-[360px] sm:rounded-2xl sm:pb-3 sm:shadow-lg">
            {ready ? <>
                <div data-testid="sun-weather" className="flex items-center gap-2 text-[13px] leading-[17px] text-[#4a5263] min-h-5">
                    <WeatherIcon cloudy={cloudy}/>
                    <span className="line-clamp-2 min-w-0" title={weatherText}>{weatherText}</span>
                </div>
                <div className="flex items-center justify-between">
                    <label htmlFor="sun-time" className="text-[22px] font-bold tabular-nums">{hhmm(model.minutes)}</label>
                    <button type="button" data-testid="sun-now" onClick={() => model.now()}
                            className="min-h-11 px-4 rounded-[10px] border-none bg-[#eef1f6] text-[14px] font-semibold text-[#141a26] cursor-pointer">{t('sun.now')}</button>
                </div>
                <input id="sun-time" data-testid="sun-slider" type="range" min={DAY_START} max={DAY_END} step={STEP} value={model.minutes}
                       aria-label={t('sun.time')} aria-valuetext={hhmm(model.minutes)} onChange={e => model.setSlot(model.ymd, Number(e.target.value))}
                       className="w-full h-11 m-0 min-h-11 cursor-pointer" style={{accentColor: '#1d73d8'}}/>
                <div data-testid="sun-days" className="flex gap-2">
                    {days.map(d => {
                        const on = d.ymd === model.ymd;
                        return (
                            <button key={d.ymd} type="button" aria-pressed={on} onClick={() => model.setSlot(d.ymd, model.minutes)}
                                    className={`flex-1 min-h-11 rounded-xl border text-[14px] font-semibold cursor-pointer
                                                ${on ? 'border-[#1d73d8] bg-[#e8f1fc] text-[#1559a8]' : 'border-[#c9cfda] bg-white text-[#141a26]'}`}>{d.label}</button>
                        );
                    })}
                </div>
            </> : (
                <p data-testid="sun-weather" className="m-0 min-h-11 flex items-center text-[14px] text-[#4a5263]">
                    {model.status === 'nodata' ? t('sun.noData') : t('sun.loading')}
                </p>
            )}
        </div>
    );
}
