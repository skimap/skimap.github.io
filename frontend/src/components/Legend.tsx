import {useEffect, useState} from 'react'
import {HEAT_GRADIENT, LAYER_LABELS, LayerId, LIFT_COLOR, PISTE_LEGEND, PISTE_LIMITS, SUN_COLORS} from '../legend'
import {StringKey, useLang} from '../i18n'
import {useBackClose} from './useBackClose'
import BottomSheet from './BottomSheet'

interface LegendProps {
    layer: LayerId;
    onLayerChange: (layer: LayerId) => void;
    hasHeat: boolean;
    /** The build has sun data: offer the Sun layer. */
    hasSun?: boolean;
    /** The build has slope surfaces: show the contour and thin-data keys. */
    hasSurface?: boolean;
    /** Another sheet (a tapped descent) is open: keep the legend sheet out of its way. */
    covered?: boolean;
    /** Phones: lift the button this many px above the bottom edge (a bar sits there). */
    lift?: number;
}

const WIDE = '(min-width: 640px)';

export function useWide() {
    const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
    useEffect(() => {
        const mq = window.matchMedia(WIDE);
        const on = () => setWide(mq.matches);
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);
    return wide;
}

const LIFT_DASH = `repeating-linear-gradient(90deg, ${LIFT_COLOR} 0 5px, transparent 5px 9px)`;
const GROUP_TEXT = ['#0d4fb0', '#b81f24', '#141a26'];

/** The layers on offer: the switcher shows when there is more than one. */
export function availableLayers(hasHeat: boolean, hasSun: boolean): LayerId[] {
    return ['piste', ...(hasHeat ? ['heat' as const] : []), ...(hasSun ? ['sun' as const] : [])];
}

const TITLES: Record<LayerId, StringKey> = {piste: 'legend.piste', heat: 'heat.title', sun: 'layer.sun'};

export function LayerButtons({layer, layers, onLayerChange}: Pick<LegendProps, 'layer' | 'onLayerChange'> & {layers: LayerId[]}) {
    const {t} = useLang();
    return <>
        {layers.map(id => (
            <button key={id} onClick={() => onLayerChange(id)} aria-pressed={layer === id}
                    className={`min-h-[44px] px-3 rounded font-medium cursor-pointer border-none ${layer === id ? 'bg-blue-600 text-white' : 'bg-transparent hover:bg-gray-100'}`}>
                {t(LAYER_LABELS[id])}
            </button>
        ))}
    </>;
}

/** The phone key: one bar of the eight steepness colours, as in the approved mockup. */
function PisteBar() {
    const {t} = useLang();
    const colours = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color));
    const labels = [`<${PISTE_LIMITS[0]}`, ...PISTE_LIMITS.slice(1).map(String), `>${PISTE_LIMITS[PISTE_LIMITS.length - 1]}`];
    return (
        <div>
            <div className="grid grid-cols-8 gap-[2px] h-[14px]">
                {colours.map((c, i) => <div key={c} style={{background: c}}
                                            className={i === 0 ? 'rounded-l' : i === colours.length - 1 ? 'rounded-r' : ''}/>)}
            </div>
            <div className="grid grid-cols-8 gap-[2px] text-[13px] text-[#4a5263] mt-[3px] tabular-nums">
                {labels.map((l, i) => <span key={l}>{l}{i === 2 || i === 5 ? '%' : ''}</span>)}
            </div>
            <div className="grid grid-cols-8 text-[13px] font-semibold mt-0.5">
                {PISTE_LEGEND.map((g, i) => (
                    <span key={g.name} style={{color: GROUP_TEXT[i], gridColumn: `span ${g.items.length}`}}>{t(g.name)}</span>
                ))}
            </div>
            <span className="flex items-center gap-2 mt-3 text-[14px] text-[#2b3242]">
                <span className="inline-block w-7 h-[3px]" style={{background: LIFT_DASH}}/>{t('lift')}
            </span>
        </div>
    );
}

/** Keys for the surface layers, and the hint that segments can be tapped. */
function SurfaceKeys() {
    const {t} = useLang();
    return (
        <div className="mt-3 flex flex-col gap-2 text-[14px] text-[#2b3242]">
            <span className="flex items-center gap-2">
                <svg width="28" height="12" viewBox="0 0 28 12" aria-hidden="true" className="shrink-0 rounded-sm bg-[#e8edf4]">
                    <line x1="0" y1="6" x2="28" y2="6" stroke="#1f2735" strokeWidth="1.4" strokeOpacity="0.8"/>
                </svg>
                {t('legend.contours')}
            </span>
            <span className="flex items-center gap-2">
                <i className="inline-block w-7 h-3 rounded-sm shrink-0"
                   style={{background: 'repeating-linear-gradient(135deg, #fff 0 2px, #9fc4ee 2px 5px)'}} aria-hidden="true"/>
                {t('legend.thin')}
            </span>
            <span className="text-[13px] text-[#4a5263]">{t('legend.tapSegment')}</span>
        </div>
    );
}

const SUN_KEY: {state: 'sun' | 'flat' | 'shade'; label: StringKey}[] = [
    {state: 'sun', label: 'sun.light.sun'}, {state: 'flat', label: 'sun.light.flat'}, {state: 'shade', label: 'sun.light.shade'},
];

/** Sun key: three swatches, as in the mockup. */
export function SunKey() {
    const {t} = useLang();
    return (
        <div className="flex flex-col gap-2 text-[14px] text-[#2b3242]">
            {SUN_KEY.map(k => (
                <span key={k.state} className="flex items-center gap-2">
                    <span className="inline-block w-7 h-[6px] rounded shrink-0" style={{background: SUN_COLORS[k.state]}} aria-hidden="true"/>
                    {t(k.label)}
                </span>
            ))}
        </div>
    );
}

function HeatKey() {
    const {t} = useLang();
    return (
        <div>
            <div className="text-[13px] font-semibold text-gray-600 mb-1">{t('heat.title')}</div>
            <div className="h-2 rounded" style={{background: HEAT_GRADIENT}}/>
            <div className="flex justify-between text-[13px] text-gray-600 mt-1"><span>{t('heat.rare')}</span><span>{t('heat.often')}</span></div>
        </div>
    );
}

/** Layer switch and colour key: a bottom sheet on phones, a panel bottom-left from 640 px. */
export default function Legend({layer, onLayerChange, hasHeat, hasSun = false, hasSurface = false, covered = false, lift = 0}: LegendProps) {
    const wide = useWide();
    const [open, setOpen] = useState(() => window.matchMedia(WIDE).matches);
    const {t} = useLang();
    const layers = availableLayers(hasHeat, hasSun);
    useBackClose(open && !covered && !wide, () => setOpen(false));
    const toggle = (
        <button onClick={() => setOpen(o => !o)} aria-expanded={open && !covered}
                title={open ? t('legend.hide') : t('legend.show')} aria-label={open ? t('legend.hide') : t('legend.show')}
                className="min-h-[44px] min-w-[44px] px-2 rounded bg-transparent hover:bg-gray-100 cursor-pointer border-none text-gray-600">
            {open && wide ? '▾' : 'ⓘ'}
        </button>
    );
    const bar = (
        <div className="flex items-center gap-1 p-1">
            {layers.length > 1 && <LayerButtons layer={layer} layers={layers} onLayerChange={onLayerChange}/>}
            {toggle}
        </div>
    );

    if (!wide) {
        return <>
            <div className="absolute bottom-8 left-2 z-[1000] rounded-md bg-white/95 shadow-md text-[14px] text-gray-800"
                 style={lift > 32 ? {bottom: lift} : undefined}>{bar}</div>
            <BottomSheet open={open && !covered} onClose={() => setOpen(false)} label={t('legend.show')}>
                <div className="pr-14 mb-2 min-h-[44px] flex items-center">
                    <h2 className="m-0 text-[18px] font-bold">{t(TITLES[layer])}</h2>
                </div>
                {layers.length > 1 && <div className="flex gap-1 mb-3"><LayerButtons layer={layer} layers={layers} onLayerChange={onLayerChange}/></div>}
                {layer === 'piste' ? <><PisteBar/>{hasSurface && <SurfaceKeys/>}</> : layer === 'sun' ? <SunKey/> : <HeatKey/>}
            </BottomSheet>
        </>;
    }

    return (
        <div className="absolute bottom-8 left-2 z-[1000] max-w-[calc(100vw-1rem)] rounded-md bg-white/95 shadow-md text-sm text-gray-800">
            {bar}
            {open && layer === 'piste' && (
                <div className="px-3 pb-3 space-y-2">
                    {PISTE_LEGEND.map(group => (
                        <div key={group.name}>
                            <div className="text-[13px] font-semibold text-gray-600 mb-1">{t(group.name)}</div>
                            <div className="flex flex-wrap gap-x-3 gap-y-1">
                                {group.items.map(item => (
                                    <span key={item.label} className="flex items-center gap-1 whitespace-nowrap">
                                        <span className="inline-block w-5 h-[5px] rounded" style={{background: item.color}}/>
                                        {item.label}
                                    </span>
                                ))}
                            </div>
                        </div>
                    ))}
                    <span className="flex items-center gap-1 whitespace-nowrap">
                        <span className="inline-block w-5 h-[3px]" style={{background: LIFT_DASH}}/>
                        {t('lift')}
                    </span>
                    {hasSurface && <SurfaceKeys/>}
                </div>
            )}
            {open && layer === 'heat' && <div className="px-3 pb-3 w-56"><HeatKey/></div>}
            {open && layer === 'sun' && <div className="px-3 pb-3 w-56"><SunKey/></div>}
        </div>
    )
}
