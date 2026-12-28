import {useMemo, useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {HUT_LABEL, type Hut} from '../map/huts'
import {findAvoidable, findPlaces, type Place} from '../route/places'
import type {AvoidKind} from '../route/ways'
import type {LatLon, RouteGraph} from '../route/graph'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'
import {CrossIcon} from '../ui/icons'
import {decimal} from '../ui/num'

const END: Record<Place['kind'], StringKey> = {liftTop: 'route.liftTop', liftBottom: 'route.liftBottom', runTop: 'route.runTop', ...HUT_LABEL}

const NONE: Hut[] = []

/** A route point without pointing at the map: by the name of a run, lift or hut, or the middle of the map (which the
 *  arrow keys move). */
export default function PlacePicker({graph, huts = NONE, centre, onPick, avoid = false}: {
    graph: RouteGraph | null; huts?: Hut[]; centre: () => LatLon | null;
    /** `kind`: with `avoid`, for one found by its name. */
    onPick: (at: LatLon, name?: string, kind?: AvoidKind) => void;
    /** Choosing a place to keep away from: whole slopes and lifts instead of their ends, and no huts. */
    avoid?: boolean;
}) {
    const {t, lang} = useLang();
    const [query, setQuery] = useState('');
    // One without a name is found by what it is.
    const named = useMemo(() => huts.map(h => ({...h, name: h.name ?? t(HUT_LABEL[h.kind])})), [huts, t]);
    const found = useMemo(() => {
        if (!graph || !query.trim()) return [];
        const near = centre() ?? [47, 13];
        return avoid ? findAvoidable(graph, query, near).map(p => ({...p, says: t(p.kind === 'lift' ? 'route.thisLift' : 'route.wholeRun'), kind: p.kind}))
            : findPlaces(graph, query, near, 6, named).map(p => ({...p, says: t(END[p.kind]), kind: undefined}));
    }, [graph, query, named, avoid, t]); // eslint-disable-line react-hooks/exhaustive-deps
    const find = t(avoid ? 'route.findAvoid' : 'route.find');
    return (
        <div className="mt-2 flex flex-col gap-1" data-testid="place-picker">
            {/* the whole width each: beside the button only half of the field's own text fitted */}
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={find} aria-label={find}
                   enterKeyHint="search" autoComplete="off" className={`${fieldClass} w-full`}
                   onKeyDown={e => { if (e.key === 'Enter' && found[0]) onPick(found[0].at, found[0].name, found[0].kind); }}/>
            {!query.trim() && <Button variant="secondary" small className="mt-1 flex items-center justify-center gap-2" onClick={() => { const at = centre(); if (at) onPick(at); }}><CrossIcon size={18}/>{t('route.mapCentre')}</Button>}
            {query.trim() !== '' && graph && (
                <ul className="list-none m-0 p-0 max-h-56 overflow-y-auto" aria-label={find}>
                    {found.map((p, i) => (
                        <li key={i}>
                            <button type="button" onClick={() => onPick(p.at, p.name, p.kind)}
                                    className="w-full min-h-[44px] px-3 py-1 text-left rounded-btn bg-transparent active:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
                                <span className="block text-body break-words">{p.name}</span>
                                <span className="block text-footnote text-ink-2">{p.says} · {format(t('route.kmAway'), {km: decimal(p.km, 1, lang)})}</span>
                            </button>
                        </li>
                    ))}
                    {found.length === 0 && <li role="status" className="px-3 py-2 text-subhead text-ink-2">{t(avoid ? 'route.findAvoidNone' : 'route.findNone')}</li>}
                </ul>
            )}
        </div>
    );
}
