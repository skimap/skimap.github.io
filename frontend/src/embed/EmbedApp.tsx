import {useCallback, useEffect, useState} from 'react'
import {useLang} from '../i18n'
import {fetchManifest, type Manifest, tileUrl} from '../map/manifest'
import {loadPlace} from '../resort/places'
import {loadResorts, resortBy, type Resort} from '../resort/resorts'
import {Button} from '../ui/Button'
import EmbedMap from './EmbedMap'

type State = {status: 'loading' | 'error'} | {status: 'ready'; manifest: Manifest; resort: Resort | null}

/** The area with this address; null when there is none. */
async function findResort(m: Manifest, slug: string | null): Promise<Resort | null> {
    if (!slug) return null
    const recorded = m.resorts ? resortBy(await loadResorts(tileUrl(m, 'resorts')), {slug}) : null
    return recorded ?? (m.areas ? loadPlace(tileUrl(m, 'areas'), {slug}) : null)
}

/** The map of one ski area. An address that names none we know shows the Alps: the other site's page then still has a map. */
export default function EmbedApp({slug}: {slug: string | null}) {
    const {t} = useLang()
    const [state, setState] = useState<State>({status: 'loading'})
    const load = useCallback(() => {
        let live = true
        setState({status: 'loading'})
        fetchManifest()
            .then(async manifest => ({manifest, resort: await findResort(manifest, slug)}))
            .then(found => { if (live) setState({status: 'ready', ...found}) })
            .catch(err => {
                console.warn('Map unavailable', err)
                if (live) setState({status: 'error'})
            })
        return () => { live = false }
    }, [slug])
    useEffect(load, [load])

    if (state.status === 'ready') return <EmbedMap manifest={state.manifest} resort={state.resort}/>
    return (
        <div role={state.status === 'error' ? 'alert' : 'status'} className="h-full flex flex-col gap-3 items-center justify-center px-6 text-center text-body text-ink">
            <p className="m-0">{t(state.status === 'error' ? 'tiles.error' : 'loading')}</p>
            {state.status === 'error' && <Button onClick={load}>{t('tiles.retry')}</Button>}
        </div>
    )
}
