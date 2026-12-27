import {useMemo, useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {HUT_LABEL, type Hut} from '../map/huts'
import {findPlaces, type Place} from '../route/places'
import type {LatLon, RouteGraph} from '../route/graph'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'
import {CrossIcon} from '../ui/icons'
import {decimal} from '../ui/num'

const END: Record<Place['kind'], StringKey> = {liftTop: 'route.liftTop', liftBottom: 'route.liftBottom', runTop: 'route.runTop', ...HUT_LABEL}

const NONE: Hut[] = []

/** A route point without pointing at the map: by the name of a run, lift or hut, or the middle of the map (which the
 *  arrow keys move). */
export default function PlacePicker({graph, huts = NONE, centre, onPick}: {graph: RouteGraph | null; huts?: Hut[]; centre: () => LatLon | null; onPick: (at: LatLon, name?: string) => void}) {
    const {t, lang} = useLang();
    const [query, setQuery] = useState('');
    // One without a name is found by what it is.
    const named = useMemo(() => huts.map(h => ({...h, name: h.name ?? t(HUT_LABEL[h.kind])})), [huts, t]);
    const found = useMemo(() => graph && query.trim() ? findPlaces(graph, query, centre() ?? [47, 13], 6, named) : [], [graph, query, named]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <div className="mt-2 flex flex-col gap-1" data-testid="place-picker">
            {/* the whole width each: beside the button only half of the field's own text fitted */}
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('route.find')} aria-label={t('route.find')}
                   enterKeyHint="search" autoComplete="off" className={`${fieldClass} w-full`}
                   onKeyDown={e => { if (e.key === 'Enter' && found[0]) onPick(found[0].at, found[0].name); }}/>
            {!query.trim() && <Button variant="secondary" small className="mt-1 flex items-center justify-center gap-2" onClick={() => { const at = centre(); if (at) onPick(at); }}><CrossIcon size={18}/>{t('route.mapCentre')}</Button>}
            {query.trim() !== '' && graph && (
                <ul className="list-none m-0 p-0 max-h-56 overflow-y-auto" aria-label={t('route.find')}>
                    {found.map((p, i) => (
                        <li key={i}>
                            <button type="button" onClick={() => onPick(p.at, p.name)}
                                    className="w-full min-h-[44px] px-3 py-1 text-left rounded-btn bg-transparent active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                                <span className="block text-body break-words">{p.name}</span>
                                <span className="block text-footnote text-ink-2">{t(END[p.kind])} · {format(t('route.kmAway'), {km: decimal(p.km, 1, lang)})}</span>
                            </button>
                        </li>
                    ))}
                    {found.length === 0 && <li role="status" className="px-3 py-2 text-subhead text-ink-2">{t('route.findNone')}</li>}
                </ul>
            )}
        </div>
    );
}
