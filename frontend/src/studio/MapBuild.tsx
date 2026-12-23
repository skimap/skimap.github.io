// Above the studio's resort list: how old the map is, and putting the previous one back.
import {useEffect, useRef, useState} from 'react'
import {format, useLang, type Lang, type StringKey} from '../i18n'
import {loadManifest, type Manifest} from '../map/manifest'
import {Button} from '../ui/Button'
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

interface Props {
  token: string
  /** The manifest the studio loaded with. */
  manifest: Manifest
  /** The version an undo was already sent for, kept by the studio so that leaving the list does not forget it. */
  sentFor: string | null
  onSent: (version: string) => void
}

export default function MapBuild({token, manifest, sentFor, onSent}: Props) {
  const [map, setMap] = useState(manifest)
  const [step, setStep] = useState<UndoStep>('idle')
  const [problem, setProblem] = useState<StringKey | null>(null)
  const live = useRef(true)
  // The page may have been open since before the last build: ask again on arriving and before confirming.
  const refresh = () => { void loadManifest().then(m => { if (live.current) setMap(m) }, () => {}) }
  useEffect(() => {
    live.current = true
    refresh()
    return () => { live.current = false }
  }, [])

  const confirm = async () => {
    const from = map.version
    setStep('busy')
    const r = await undoMap(from, token)
    if (r.ok) onSent(from)
    if (!live.current) return
    if (!r.ok) setProblem(undoError(r))
    setStep('idle')
  }
  return <MapBuildView manifest={map} step={step} sent={sentFor === map.version} problem={problem}
    onAsk={() => { setProblem(null); setStep('confirm'); refresh() }} onCancel={() => setStep('idle')} onConfirm={() => void confirm()}/>
}
