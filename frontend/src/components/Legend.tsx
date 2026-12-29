import {ReactNode, useEffect, useRef, useState} from 'react'
import {useGlide} from './useGlide'
import {HEAT_GRADIENT, LAYER_LABELS, LayerId, LIFT_COLOR, PISTE_LEGEND, CONTOUR_COLOR, CONTOUR_KEY_GROUND, FLAT_COLOR, FLAT_DASH_COLOR, THIN_HATCH, PISTE_LIMITS, SUN_COLORS} from '../legend'
import {STATES, type LightState} from '../sun/light'
import {StringKey, useLang} from '../i18n'
import {useBackClose} from './useBackClose'
import {legendForm, legendStartsOpen} from './barLayout'
import {useViewportWidth} from './useViewportWidth'
import BottomSheet from './BottomSheet'
import {Segmented} from '../ui/Segmented'
import {SWATCH_RING} from '../ui/StatTile'
import {SwitchRow} from '../ui/SwitchRow'
import {drawsNames, NAMES_ON, NamesShown} from '../map/names'
import {ChevronIcon, InfoIcon} from '../ui/icons'
import {Grown, useGrowing} from '../ui/Growing'

interface LayerProps {
    layer: LayerId;
    onLayerChange: (layer: LayerId) => void;
    hasHeat: boolean;
    /** The build has sun data: offer the Sun layer. */
    hasSun?: boolean;
    /** The build has slope surfaces: show the height line, flat-area and thin-data keys. */
    hasSurface?: boolean;
    /** The build has the European archive, which carries the slope and lift names: offer their switches. */
    hasNames?: boolean;
    names?: NamesShown;
    onNames?: (names: NamesShown) => void;
    /** The tracks and slope sections are drawn. The switch is offered with both `hasSurface` and `hasNames`. */
    recorded?: boolean;
    onRecorded?: (on: boolean) => void;
    /** The build has the huts and toilets: offer their switch. */
    hasHuts?: boolean;
    huts?: boolean;
    onHuts?: (on: boolean) => void;
    /** Closed lifts and slopes are drawn faint; the switch is offered where `onFaint` is given. */
    faint?: boolean;
    onFaint?: (on: boolean) => void;
}

interface LegendProps extends LayerProps {
    /** Phones: lift the key bar this many px above the bottom edge (a bar sits there). */
    lift?: number;
    /** Phones: the key bar opens the layers sheet. */
    onOpenLayers: () => void;
    /** Phones: the bottom bar is showing, so `lift` is measured from above it and the home-indicator padding. */
    bottomBar?: boolean;
    /** Push the key right by this many px (a left panel is there). */
    layersOffset?: number;
    /** Room a right panel takes: the key turns into the compact bar when the card no longer fits. */
    rightOffset?: number;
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

/** Runs without a recording, dashed on the map in the colour of their steepness. */
const ESTIMATE_DASH = `repeating-linear-gradient(90deg, ${PISTE_LEGEND[0].items[0].color} 0 5px, transparent 5px 7px, ${PISTE_LEGEND[1].items[0].color} 7px 12px, transparent 12px 14px)`;
const LIFT_DASH = `repeating-linear-gradient(90deg, ${LIFT_COLOR} 0 5px, transparent 5px 9px)`;

/** The layers on offer: the switcher shows when there is more than one. */
export function availableLayers(hasHeat: boolean, hasSun: boolean): LayerId[] {
    return ['piste', ...(hasHeat ? ['heat' as const] : []), ...(hasSun ? ['sun' as const] : [])];
}

/** The layer switch: a segmented control when there is a choice. */
function LayerSwitch({layer, layers, onLayerChange}: Pick<LayerProps, 'layer' | 'onLayerChange'> & {layers: LayerId[]}) {
    const {t} = useLang();
    if (layers.length < 2) return null;
    return <Segmented label={t('layers.title')} value={layer} onChange={onLayerChange}
                      options={layers.map(id => ({value: id, label: t(LAYER_LABELS[id])}))}/>;
}

/** The phone key: one bar of the eight steepness colours, as in the approved mockup. */
function PisteBar({recorded, closed, children}: {recorded: boolean; closed: boolean; children?: ReactNode}) {
    const {t} = useLang();
    const colours = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color));
    const labels = [`<${PISTE_LIMITS[0]}`, ...PISTE_LIMITS.slice(1).map(String), `>${PISTE_LIMITS[PISTE_LIMITS.length - 1]}`];
    return (
        <div>
            <div className="grid grid-cols-8 gap-[2px] h-[14px] px-px">
                {colours.map((c, i) => <div key={c} style={{background: c}}
                                            className={`${SWATCH_RING} ${i === 0 ? 'rounded-l-[2px]' : i === colours.length - 1 ? 'rounded-r-[2px]' : ''}`}/>)}
            </div>
            <div className="grid grid-cols-8 gap-[2px] text-footnote text-ink-2 mt-[3px] tabular-nums">
                {labels.map((l, i) => <span key={l}>{l}{i === 2 || i === 5 ? '%' : ''}</span>)}
            </div>
            <div className="grid grid-cols-8 text-footnote font-semibold text-ink mt-0.5">
                {PISTE_LEGEND.map(g => (
                    <span key={g.name} className="min-w-0 break-words" style={{gridColumn: `span ${g.items.length}`}}>{t(g.name)}</span>
                ))}
            </div>
            {children}
            {(recorded || closed) && <div className="flex flex-wrap gap-x-5 gap-y-2 mt-3 text-subhead text-ink">
                {recorded && <span className="flex items-center gap-2">
                    <span className="inline-block w-7 h-[3px]" style={{background: LIFT_DASH}}/>{t('lift')}
                </span>}
                {closed && <ClosedKey/>}
            </div>}
        </div>
    );
}

/** The switch for the tracks and slope sections. On a phone right under the colours, where the sheet shows it without
 *  scrolling; in a laptop's panel in the row of the others. */
function RecordedSwitch({layer, hasSurface, hasNames, recorded = true, onRecorded}: Pick<LayerProps, 'layer' | 'hasSurface' | 'hasNames' | 'recorded' | 'onRecorded'>) {
    const {t} = useLang();
    if (layer !== 'piste' || !hasSurface || !hasNames) return null;
    return <SwitchRow label={t('layers.recorded')} checked={recorded} onChange={on => onRecorded?.(on)}/>;
}

/** The key of what is drawn faint. */
function ClosedKey() {
    const {t} = useLang();
    return (
        <span className="flex items-center gap-2" data-testid="key-closed">
            <span className="inline-block w-7 h-[4px] shrink-0 opacity-30" style={{background: PISTE_LEGEND[0].items[0].color}} aria-hidden="true"/>
            {t('legend.closed')}
        </span>
    );
}

/** The key of the dashed runs. */
function EstimateKey({text}: {text: StringKey}) {
    const {t} = useLang();
    return (
        <span className="flex items-center gap-2">
            <span className="inline-block w-7 h-[3px] shrink-0" style={{background: ESTIMATE_DASH}} aria-hidden="true"/>
            {t(text)}
        </span>
    );
}

/** Keys for the surface layers, and the hint that segments can be tapped; with the recordings off only the dashes. */
function SurfaceKeys({recorded}: {recorded: boolean}) {
    const {t} = useLang();
    if (!recorded) return <div className="mt-3 text-subhead text-ink"><EstimateKey text="legend.estimatedAll"/></div>;
    return (
        <div className="mt-3 flex flex-col gap-2 text-subhead text-ink">
            <span className="flex items-center gap-2">
                <svg width="28" height="12" viewBox="0 0 28 12" aria-hidden="true" className="shrink-0 rounded-[2px]" style={{background: CONTOUR_KEY_GROUND}}>
                    <line x1="0" y1="6" x2="28" y2="6" stroke={CONTOUR_COLOR} strokeWidth="1.4" strokeOpacity="0.8"/>
                </svg>
                {t('legend.contours')}
            </span>
            <span className="flex items-center gap-2">
                <svg width="28" height="12" viewBox="0 0 28 12" aria-hidden="true" className="shrink-0">
                    <defs>
                        <linearGradient id="flat-fade">
                            <stop offset="0" stopColor={PISTE_LEGEND[0].items[0].color}/>
                            <stop offset="0.35" stopColor={FLAT_COLOR}/>
                            <stop offset="0.65" stopColor={FLAT_COLOR}/>
                            <stop offset="1" stopColor={PISTE_LEGEND[0].items[0].color}/>
                        </linearGradient>
                    </defs>
                    <rect width="28" height="12" rx="2" fill="url(#flat-fade)"/>
                    <path d="M4 4.5h5M12 7.5h5M20 4.5h5" stroke={FLAT_DASH_COLOR}/>
                </svg>
                {t('seg.flatArea')}
            </span>
            <span className="flex items-center gap-2">
                <i className="inline-block w-7 h-3 rounded-[2px] shrink-0"
                   style={{background: THIN_HATCH}} aria-hidden="true"/>
                {t('legend.thin')}
            </span>
            <EstimateKey text="legend.estimated"/>
            <span className="text-footnote text-ink-2">{t('legend.tapSegment')}</span>
        </div>
    );
}

const SUN_LABELS: Record<LightState, StringKey> = {
    sun: 'sun.light.sun', dim: 'sun.light.dim', flat: 'sun.light.flat', shade: 'sun.light.shade',
};
const SUN_KEY = STATES.map(state => ({state, label: SUN_LABELS[state]}));

/** Sun key: a swatch for every light that a run can have. */
export function SunKey() {
    const {t} = useLang();
    return (
        <div className="flex flex-col gap-2 text-subhead text-ink">
            {SUN_KEY.map(k => (
                <span key={k.state} className="flex items-center gap-2">
                    <span className="inline-block w-7 h-[6px] rounded-[2px] shrink-0" style={{background: SUN_COLORS[k.state]}} aria-hidden="true"/>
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
            <div className="text-footnote font-semibold text-ink-2 mb-1">{t('heat.title')}</div>
            <div className="h-2 rounded-[2px]" style={{background: HEAT_GRADIENT}}/>
            <div className="flex justify-between text-footnote text-ink-2 mt-1"><span>{t('heat.rare')}</span><span>{t('heat.often')}</span></div>
        </div>
    );
}

/** The key for one layer. */
function LayerKey({layer, hasSurface, recorded, closed, children}: {layer: LayerId; hasSurface: boolean; recorded: boolean; closed: boolean; children?: ReactNode}) {
    return layer === 'piste' ? <><PisteBar recorded={recorded} closed={closed}>{children}</PisteBar>{hasSurface && <SurfaceKeys recorded={recorded}/>}</> : layer === 'sun' ? <SunKey/> : <HeatKey/>;
}

/** A thumbnail of the layer's colours, for the phone key bar. */
function MiniStrip({layer}: {layer: LayerId}) {
    if (layer === 'sun') {
        return <span aria-hidden="true" className="shrink-0 flex gap-[2px]">
            {SUN_KEY.map(k => <span key={k.state} className={`w-3 h-[6px] rounded-[2px] ${SWATCH_RING}`} style={{background: SUN_COLORS[k.state]}}/>)}
        </span>;
    }
    const background = layer === 'heat' ? HEAT_GRADIENT : `linear-gradient(90deg, ${PISTE_LEGEND.flatMap(g => g.items.map(i => i.color)).join(', ')})`;
    return <span aria-hidden="true" className={`shrink-0 w-12 h-[6px] rounded-[2px] ${SWATCH_RING}`} style={{background}}/>;
}

/** The switches for the slope and lift names, in the views that draw them, and the one for the huts and toilets, in
 *  every view. `two`: beside each other, so that the panel of a laptop covers less of the map. `children`: a switch
 *  that goes after them. */
function DrawnSwitches({layer, hasNames, names = NAMES_ON, onNames, hasHuts, huts = true, onHuts, faint = true, onFaint, two = false, children}: Pick<LayerProps, 'layer' | 'hasNames' | 'names' | 'onNames' | 'hasHuts' | 'huts' | 'onHuts' | 'faint' | 'onFaint'> & {two?: boolean; children?: ReactNode}) {
    const {t} = useLang();
    const named = hasNames && drawsNames(layer);
    const closed = named && layer === 'piste' && onFaint;
    if (!named && !hasHuts) return null;
    return (
        <div className={`mt-2 ${two ? 'grid grid-cols-2 gap-x-6' : ''}`}>
            {named && <>
                <SwitchRow label={t('names.runs')} checked={names.runs} onChange={runs => onNames?.({...names, runs})}/>
                <SwitchRow label={t('names.lifts')} checked={names.lifts} onChange={lifts => onNames?.({...names, lifts})}/>
            </>}
            {hasHuts && <SwitchRow label={t('layers.huts')} checked={huts} onChange={on => onHuts?.(on)}/>}
            {closed && <SwitchRow label={t('layers.closed')} checked={faint} onChange={closed}/>}
            {children}
        </div>
    );
}

/** The layers sheet: the switch above the key of the chosen layer. */
export function LayersSheet({open, onClose, layer, onLayerChange, hasHeat, hasSun = false, hasSurface = false, hasNames = false, names, onNames, recorded = true, onRecorded, hasHuts, huts, onHuts, faint, onFaint}: LayerProps & {open: boolean; onClose: () => void}) {
    const {t} = useLang();
    useBackClose(open, onClose);
    const layers = availableLayers(hasHeat, hasSun);
    const drawn = {layer, hasNames, names, onNames, hasHuts, huts, onHuts, faint, onFaint};
    return (
        <BottomSheet open={open} onClose={onClose} title={t('layers.title')}>
            {layers.length > 1 && <div className="mb-3"><LayerSwitch layer={layer} layers={layers} onLayerChange={onLayerChange}/></div>}
            <LayerKey layer={layer} hasSurface={hasSurface} recorded={recorded} closed={hasNames && faint !== false && !!onFaint}>
                <div className="mt-1"><RecordedSwitch layer={layer} hasSurface={hasSurface} hasNames={hasNames} recorded={recorded} onRecorded={onRecorded}/></div>
            </LayerKey>
            <DrawnSwitches {...drawn}/>
        </BottomSheet>
    );
}

/** Phones: a compact key bar bottom-left that opens the layers sheet. From 640 px: the panel bottom-left. */
export default function Legend({layer, onLayerChange, hasHeat, hasSun = false, hasSurface = false, hasNames = false, names, onNames, recorded = true, onRecorded, hasHuts, huts, onHuts, faint, onFaint, lift = 0, onOpenLayers, bottomBar = false, layersOffset = 0, rightOffset = 0}: LegendProps) {
    const wide = useWide();
    const viewportWidth = useViewportWidth();
    // Only the first screen decides: from then on the key stays as the person left it, whatever the window's size.
    const [open, setOpen] = useState(() => legendStartsOpen(window.innerWidth, window.innerHeight));
    const {t} = useLang();
    const layers = availableLayers(hasHeat, hasSun);
    const bar = useRef<HTMLButtonElement>(null);
    useGlide(bar, 'left');
    const card = useGrowing(open ? layer : null);
    useGlide(card.box, 'left');
    const drawn = {layer, hasNames, names, onNames, hasHuts, huts, onHuts, faint, onFaint};

    if (legendForm(wide, viewportWidth, layersOffset, rightOffset, !open) === 'bar') {
        return (
            <button ref={bar} type="button" onClick={onOpenLayers} data-testid="legend"
                    className="press absolute bottom-8 left-2 z-[1000] max-w-[calc(100%-1rem)] glass rounded-btn shadow-control h-11 px-3 flex items-center gap-2 text-subhead font-semibold text-ink active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text"
                    style={{...(bottomBar ? {bottom: `calc(${lift}px + env(safe-area-inset-bottom))`} : lift > 32 ? {bottom: lift} : {}), ...(layersOffset > 0 ? {left: 8 + layersOffset} : {})}}>
                <span className="min-w-0 truncate">{t(LAYER_LABELS[layer])}</span>
                <MiniStrip layer={layer}/>
            </button>
        );
    }

    return (
        <div ref={card.box} data-testid="legend" style={layersOffset > 0 ? {left: 8 + layersOffset} : undefined}
             className="absolute bottom-8 left-2 z-[1000] max-w-[calc(100vw-1rem)] glass rounded-btn shadow-control text-subhead text-ink">
            <div className="flex items-center gap-1 p-1">
                {layers.length > 1 && <div className="min-w-[200px]"><LayerSwitch layer={layer} layers={layers} onLayerChange={onLayerChange}/></div>}
                <button type="button" aria-label={open ? t('legend.hide') : t('legend.show')} title={open ? t('legend.hide') : t('legend.show')} aria-expanded={open} onClick={() => setOpen(o => !o)}
                        className={`press min-w-11 h-11 shrink-0 flex items-center justify-center gap-2 ${open ? '' : 'px-3'} rounded-btn bg-transparent active:bg-surface-2 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text`}>
                    {open ? <span className="rotate-90 flex"><ChevronIcon/></span> : <><MiniStrip layer={layer}/><InfoIcon/></>}
                </button>
            </div>
            {/* The piste key scrolls on a short screen (a phone held sideways), so the panel's top stays on it. */}
            {open && layer === 'piste' && (
                <Grown key="piste" card={card} className="px-3 pb-3 space-y-2 max-h-[calc(100dvh-10rem)] overflow-y-auto">
                    {PISTE_LEGEND.map(group => (
                        <div key={group.name} className="flex items-center gap-3">
                            <div className="w-32 shrink-0 text-footnote font-semibold text-ink-2">{t(group.name)}</div>
                            <div className="flex flex-wrap gap-x-3 gap-y-1">
                                {group.items.map(item => (
                                    <span key={item.label} className="flex items-center gap-1 whitespace-nowrap">
                                        <span className={`inline-block w-5 h-[5px] rounded-[2px] ${SWATCH_RING}`} style={{background: item.color}}/>
                                        {item.label}
                                    </span>
                                ))}
                            </div>
                        </div>
                    ))}
                    <div className="flex flex-wrap gap-x-5 gap-y-2 text-subhead text-ink empty:hidden">
                        {recorded && <span className="flex items-center gap-2">
                            <span className="inline-block w-7 h-[3px]" style={{background: LIFT_DASH}}/>
                            {t('lift')}
                        </span>}
                        {hasNames && faint !== false && onFaint && <ClosedKey/>}
                    </div>
                    {hasSurface && <SurfaceKeys recorded={recorded}/>}
                    <DrawnSwitches {...drawn} two>
                        <RecordedSwitch layer={layer} hasSurface={hasSurface} hasNames={hasNames} recorded={recorded} onRecorded={onRecorded}/>
                    </DrawnSwitches>
                </Grown>
            )}
            {open && layer === 'heat' && <Grown key="heat" card={card} className="px-3 pb-3 w-56"><HeatKey/><DrawnSwitches {...drawn}/></Grown>}
            {open && layer === 'sun' && <Grown key="sun" card={card} className="px-3 pb-3"><SunKey/><DrawnSwitches {...drawn} two/></Grown>}
        </div>
    )
}
