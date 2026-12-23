// Above the studio's resort list: how old the map is, and putting the previous one back.
import {useEffect, useState} from 'react'
import {format, useLang, type Lang, type StringKey} from '../i18n'
import {loadManifest, type Manifest} from '../map/manifest'
import {Button} from '../ui/Button'
import type {DayResult} from '../day/client'
import {undoMap} from './api'

export type UndoStep = 'idle' | 'confirm' | 'busy'

/** When a build was made, from its version (YYYYMMDD-HHMM-sha, in UTC). */
export function versionTime(version: string): Date | null {
  const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)-/.exec(version)
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])) : null
}

/** "22 December at 03:25", in local time. */
export function dateTime(d: Date, lang: Lang): string {
  return d.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-GB', {month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'})
}

export function undoError(r: {status: number | 'offline'; code?: string}): StringKey {
  if (r.code === 'already_running') return 'studio.map.busy'
  if (r.code === 'no_token') return 'owner.build.noToken'
  if (r.code === 'github_failed') return 'owner.build.github'
  return 'studio.failed'
}

interface ViewProps {
  manifest: Manifest
  step: UndoStep
  /** The server took the request to replace this map. */
  sent: boolean
  problem: StringKey | null
  onAsk: () => void
  onCancel: () => void
  onConfirm: () => void
}

export function MapBuildView({manifest, step, sent, problem, onAsk, onCancel, onConfirm}: ViewProps) {
  const {t, lang} = useLang()
  const built = new Date(manifest.built)
  const back = manifest.previous ? versionTime(manifest.previous) : null
  return (
    <section data-testid="map-build" className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pt-4">
      {!Number.isNaN(built.getTime()) && <p className="m-0 text-body text-ink">{format(t('studio.map.from'), {time: dateTime(built, lang)})}</p>}
      {manifest.paused && <p className="m-0 text-subhead text-ink-2">{t('studio.map.paused')}</p>}
      {sent && <p role="status" className="m-0 text-subhead text-ink">{t('studio.map.sent')}</p>}
      {!sent && back && step === 'idle' && (
        <Button variant="secondary" className="self-start" data-testid="map-undo" onClick={onAsk}>{t('studio.map.back')}</Button>
      )}
      {!sent && back && step !== 'idle' && (
        <div role="alert" className="flex flex-col gap-2">
          <p className="m-0 text-subhead text-ink">{format(t('studio.map.confirm'), {time: dateTime(back, lang)})}</p>
          <div className="flex flex-wrap gap-2">
            <Button data-testid="map-undo-yes" disabled={step === 'busy'} onClick={onConfirm}>{t('studio.map.yes')}</Button>
            <Button variant="plain" disabled={step === 'busy'} onClick={onCancel}>{t('studio.cancel')}</Button>
          </div>
        </div>
      )}
      {problem && <p role="alert" className="m-0 text-subhead text-danger">{t(problem)}</p>}
    </section>
  )
}

export interface UndoState { map: Manifest; step: UndoStep; problem: StringKey | null }

/** How long confirming waits for the map to be read again. A stalled read must not keep Yes and Cancel off:
 * the version on screen is sent then, and the workflow refuses it when it is no longer the live one. */
const REREAD_WAIT_MS = 5000

interface UndoDeps {
  load: () => Promise<Manifest>
  send: (from: string) => Promise<DayResult<void>>
  onSent: (version: string) => void
  onState: (state: UndoState) => void
}

/** The asking and sending behind MapBuild. The page may have been open since before the last build, so the
 * map is read again on arriving and before confirming, and only the version on screen is ever sent. */
export function createUndo(first: Manifest, deps: UndoDeps) {
  let state: UndoState = {map: first, step: 'idle', problem: null}
  let reading: Promise<void> = Promise.resolve()
  const set = (change: Partial<UndoState>) => { state = {...state, ...change}; deps.onState(state) }
  let latest = 0 // a read counts only until the next one starts or an undo is sent
  const refresh = () => {
    const n = ++latest
    reading = deps.load().then(map => { if (n === latest) set({map}) }, () => {})
  }
  return {
    refresh,
    ask() { set({step: 'confirm', problem: null}); refresh() },
    cancel() { set({step: 'idle'}) },
    async confirm() {
      const shown = state.map.version
      set({step: 'busy'})
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([reading, new Promise<void>(done => { timer = setTimeout(done, REREAD_WAIT_MS) })])
      clearTimeout(timer)
      if (state.map.version !== shown) { set({step: 'confirm'}); return } // another map by now: ask again
      latest++
      const r = await deps.send(shown)
      if (r.ok) deps.onSent(shown)
      set({step: 'idle', problem: r.ok ? null : undoError(r)})
    },
  }
}

interface Props {
  token: string
  /** The manifest the studio loaded with. */
  manifest: Manifest
  /** The version an undo was already sent for, kept by the studio so that leaving the list does not forget it. */
  sentFor: string | null
  onSent: (version: string) => void
}

export default function MapBuild({token, manifest, sentFor, onSent}: Props) {
  const [{map, step, problem}, setState] = useState<UndoState>({map: manifest, step: 'idle', problem: null})
  const [undo] = useState(() => createUndo(manifest, {load: loadManifest, send: from => undoMap(from, token), onSent, onState: setState}))
  useEffect(() => { undo.refresh() }, [undo])
  return <MapBuildView manifest={map} step={step} sent={sentFor === map.version} problem={problem}
    onAsk={undo.ask} onCancel={undo.cancel} onConfirm={() => void undo.confirm()}/>
}
