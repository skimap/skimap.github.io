import {useEffect, useState} from 'react'
import {useLang} from '../i18n'
import {pisteColor} from '../legend'
import {DescentStats, formatLength, loadDescentStats} from '../map/descents'
import BottomSheet from './BottomSheet'

interface DescentSheetProps {
    /** URL of descents.json */
    statsUrl: string;
    id: number | null;
    onClose: () => void;
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; stats: DescentStats };

function Stat({label, value, swatch}: { label: string; value: string; swatch?: string }) {
    return (
        <div className="rounded-xl bg-[#f3f5f9] px-3 py-2 flex flex-col gap-0.5">
            <span className="text-sm text-[#4a5263]">{label}</span>
            <span className="flex items-center gap-2">
                {swatch && <i className="w-3.5 h-7 rounded" style={{background: swatch}} aria-hidden="true"/>}
                <b className="text-[28px] leading-none font-bold tabular-nums">{value}</b>
            </span>
        </div>
    );
}

/** Numbers for one tapped descent. Project 2's segment sheet replaces it. */
export default function DescentSheet({statsUrl, id, onClose}: DescentSheetProps) {
    const {lang, t} = useLang();
    const [state, setState] = useState<State>({status: 'loading'});
    useEffect(() => {
        if (id === null) return;
        let live = true;
        setState({status: 'loading'});
        loadDescentStats(statsUrl)
            .then(all => {
                const stats = all.get(id);
                if (live) setState(stats ? {status: 'ready', stats} : {status: 'error'});
            })
            .catch(() => { if (live) setState({status: 'error'}); });
        return () => { live = false; };
    }, [statsUrl, id]);

    const date = state.status === 'ready'
        ? new Date(`${state.stats.date}T12:00:00`).toLocaleDateString(lang === 'hu' ? 'hu-HU' : 'en-GB',
            {year: 'numeric', month: 'long', day: 'numeric'})
        : '';
    return (
        <BottomSheet open={id !== null} onClose={onClose} label={t('sheet.title')}>
            <div className="flex flex-col gap-3" data-testid="descent-sheet">
                <div className="pr-14 min-h-[44px]">
                    <h2 className="m-0 text-[24px] leading-tight font-bold">{t('sheet.title')}</h2>
                    {state.status === 'ready' && <p className="m-0 mt-0.5 text-[15px] text-[#4a5263]">{date}</p>}
                </div>
                {state.status === 'loading' && <p role="status" className="m-0 text-[15px] text-[#4a5263]">{t('sheet.loading')}</p>}
                {state.status === 'error' && <p role="alert" className="m-0 text-[15px] text-[#b81f24]">{t('sheet.error')}</p>}
                {state.status === 'ready' && (
                    <div className="grid grid-cols-2 gap-2.5">
                        <Stat label={t('sheet.avg')} value={`${Math.round(state.stats.avg)}%`} swatch={pisteColor(state.stats.avg)}/>
                        <Stat label={t('sheet.max')} value={`${Math.round(state.stats.max)}%`} swatch={pisteColor(state.stats.max)}/>
                        <Stat label={t('sheet.length')} value={formatLength(state.stats.len)}/>
                        <Stat label={t('sheet.drop')} value={`${Math.round(state.stats.drop)} m`}/>
                    </div>
                )}
            </div>
        </BottomSheet>
    );
}
