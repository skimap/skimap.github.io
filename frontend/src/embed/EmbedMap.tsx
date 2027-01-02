import {useCallback, useEffect, useMemo, useState} from 'react'
import type maplibregl from 'maplibre-gl'
import BottomSheet from '../components/BottomSheet'
import {DescentBody} from '../components/DescentSheet'
import {EstimateBody, estimateTitle} from '../components/EstimateSheet'
import MapView from '../components/MapView'
import {Recorded, SegmentBody, SegmentSubtitle, segmentTitle} from '../components/SegmentSheet'
import {useKeepInView} from '../components/useKeepInView'
import {dayEnabled} from '../day/client'
import {cardHidden, useHiddenSet} from '../day/hidden'
import {useLang} from '../i18n'
import {PISTE_LEGEND, PISTE_LIMITS} from '../legend'
import {DESCENTS_FROM, type DescentStats, loadDescentStats} from '../map/descents'
import {useZoomedTo} from '../map/useZoomedTo'
import type {Estimate} from '../map/estimate'
import {NO_HUTS} from '../map/huts'
import type {SheetBox} from '../map/keepInView'
import {type Manifest, tileUrl} from '../map/manifest'
import {NAMES_ON} from '../map/names'
import {loadSegmentStats, lowEdge, type SegmentStats} from '../map/segments'
import {placeName} from '../resort/places'
import {type Resort, resortUrl} from '../resort/resorts'
import type {LatLon} from '../route/graph'
import {createSlotStore} from '../sun/slot'
import {IconButton} from '../ui/Button'
import {MinusIcon, PlusIcon} from '../ui/icons'
import {SWATCH_RING} from '../ui/StatTile'

/** What was tapped, and where. */
type Picked = {at: LatLon} & ({kind: 'segment'; id: string} | {kind: 'descent'; id: number} | {kind: 'estimate'; estimate: Estimate})

const NONE: never[] = []
const nothing = () => {}
/** The sun view is not offered here (its forecast is not free for other sites), but the map asks for a time. */
const NO_SUN = createSlotStore({ymd: '2026-01-01', minutes: 720})

/** The numbers of a tapped line: undefined while they load, null when they cannot be had. */
function useStats<K, V>(key: K | null, load: (key: K) => Promise<V | undefined>): V | null | undefined {
    const [found, setFound] = useState<{key: K; value: V | null} | null>(null)
    useEffect(() => {
        if (key === null) return
        let live = true
        load(key).then(v => { if (live) setFound({key, value: v ?? null}) }, () => { if (live) setFound({key, value: null}) })
        return () => { live = false }
    }, [key, load])
    return found && found.key === key ? found.value : undefined
}

/** The steepness colours with their limits. */
function Key() {
    const {t} = useLang()
    const colours = PISTE_LEGEND.flatMap(g => g.items.map(i => i.color))
    const labels = [`<${PISTE_LIMITS[0]}`, ...PISTE_LIMITS.slice(1), `>${PISTE_LIMITS[PISTE_LIMITS.length - 1]}`]
    return (
        <div data-testid="embed-key" className="absolute bottom-2 left-2 z-[1000] glass rounded-btn shadow-control px-3 py-1.5 pointer-events-none text-ink">
            <p className="m-0 text-footnote font-semibold">{t('layer.piste')} (%)</p>
            <div className="grid grid-cols-8 gap-[2px] w-[232px] text-footnote text-ink-2 tabular-nums">
                {colours.map((c, i) => <span key={c}>
                    <i aria-hidden="true" className={`block h-2 mb-0.5 ${SWATCH_RING}`} style={{background: c}}/>{labels[i]}
                </span>)}
            </div>
        </div>
    )
}

export default function EmbedMap({manifest, resort}: {manifest: Manifest; resort: Resort | null}) {
    const {t, lang} = useLang()
    const [map, setMap] = useState<maplibregl.Map | null>(null)
    const [picked, setPicked] = useState<Picked | null>(null)
    const [box, setBox] = useState<SheetBox | null>(null)
    const close = useCallback(() => setPicked(null), [])

    // What people took off the map since it was built is not shown here either.
    const [descents, setDescents] = useState<DescentStats[] | null>(null)
    const descentsUrl = tileUrl(manifest, 'descents')
    const runsShown = useZoomedTo(map, DESCENTS_FROM)
    useEffect(() => {
        if (!runsShown || !dayEnabled()) return // the map comes first
        let live = true
        loadDescentStats(descentsUrl).then(m => { if (live) setDescents([...m.values()]) }).catch(nothing)
        return () => { live = false }
    }, [runsShown, descentsUrl])
    const {ids: hidden, segments: hiddenSegments} = useHiddenSet(descents, manifest.version, manifest.segments)

    const segment = picked?.kind === 'segment' ? picked.id : null
    const descent = picked?.kind === 'descent' ? picked.id : null
    const estimate = picked?.kind === 'estimate' ? picked.estimate : null
    const gone = cardHidden(segment, hiddenSegments) || (descent !== null && hidden.includes(descent))
    useEffect(() => { if (gone) close() }, [gone, close])

    const segmentStats = useStats<string, SegmentStats>(segment, useCallback(id => loadSegmentStats(tileUrl(manifest, 'segstats')).then(all => all[id]), [manifest]))
    const descentStats = useStats<number, DescentStats>(descent, useCallback(id => loadDescentStats(descentsUrl).then(all => all.get(id)), [descentsUrl]))
    const tilt = useMemo(() => segmentStats ? lowEdge(segmentStats) : null, [segmentStats])
    useKeepInView(map, picked?.at ?? null, box, {topInset: 64, off: false})

    // A tap beside a line says so for each kind of line; only the kind that is open closes.
    const pick = <T,>(kind: Picked['kind'], make: (v: T, at: LatLon) => Picked) => (v: T | null, at: LatLon | null) =>
        setPicked(now => v !== null && at ? make(v, at) : now?.kind === kind ? null : now)

    const stats = segment !== null ? segmentStats : descent !== null ? descentStats : undefined
    const title = estimate ? estimateTitle(estimate, t) : segment !== null ? segmentTitle(segmentStats ?? null, t) : t('sheet.title')
    const site = new URL('../', window.location.href.split(/[?#]/)[0]).href
    return (
        <main className="relative h-full w-full overflow-hidden">
            <MapView manifest={manifest} circles={NONE} otherAreas={NONE} layer="piste" lang={lang} selected={descent} segment={segment} estimate={estimate?.id ?? null} closed={NONE}
                     tilt={tilt} sunBlock={null} sunForecast={null} sunSlot={NO_SUN} sunEdge={null} hidden={hidden} hiddenSegments={hiddenSegments} highlight={NONE}
                     names={NAMES_ON} recorded huts={NO_HUTS} hutsShown={false} onHut={nothing} onSunEdge={nothing} picking={false} onPick={nothing} onDrop={nothing}
                     onLayer={nothing} onMap={setMap}
                     onSegment={pick<string>('segment', (id, at) => ({kind: 'segment', id, at}))}
                     onDescent={pick<number>('descent', (id, at) => ({kind: 'descent', id, at}))}
                     onEstimate={pick<Estimate>('estimate', (e, at) => ({kind: 'estimate', estimate: e, at}))}
                     embed={{box: resort?.box ?? null, hints: {touch: t('embed.twoFingers'), ctrl: t('embed.ctrl'), cmd: t('embed.cmd')}}}/>

            <div className="absolute top-2 left-2 right-2 z-[1000] flex items-start justify-between gap-2 pointer-events-none">
                <a href={resort ? resortUrl(site, resort) : site} target="_blank" rel="noopener" data-testid="embed-link"
                   className="pointer-events-auto min-w-0 min-h-[44px] px-3 py-1 flex flex-col justify-center glass rounded-btn shadow-control text-ink no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
                    {resort && <span className="block truncate text-subhead font-semibold">{placeName(resort, t)}</span>}
                    <span className="block text-footnote font-semibold text-accent-text">{t('embed.open')} <span aria-hidden="true">↗</span></span>
                    {resort?.estimated && <span className="block text-footnote text-ink-2">{t('embed.estimated')}</span>}
                </a>
                <div className="pointer-events-auto shrink-0 glass rounded-btn shadow-control flex flex-col">
                    <IconButton variant="map" label={t('embed.zoomIn')} onClick={() => map?.zoomIn()}><PlusIcon/></IconButton>
                    <IconButton variant="map" label={t('embed.zoomOut')} onClick={() => map?.zoomOut()}><MinusIcon/></IconButton>
                </div>
            </div>

            <Key/>

            <BottomSheet open={picked !== null} onClose={close} onBox={setBox} title={title} subtitle={segment !== null && segmentStats ? <SegmentSubtitle s={segmentStats}/> : undefined}>
                <div className="flex flex-col gap-3" data-testid="embed-card">
                    {estimate ? <EstimateBody e={estimate}/>
                        : stats === undefined ? <p role="status" className="m-0 text-subhead text-ink-2">{t('sheet.loading')}</p>
                        : stats === null ? <p role="alert" className="m-0 text-subhead text-danger">{t('sheet.error')}</p>
                        : segment !== null ? <><SegmentBody s={stats as SegmentStats} verdict={false}/><Recorded s={stats as SegmentStats}/></> : <DescentBody stats={stats as DescentStats}/>}
                </div>
            </BottomSheet>
        </main>
    )
}
