// The bin: tracks moved out of the way. Both roles can restore; only the owner can empty it for good.
import {useEffect, useState} from 'react'
import {format, useLang, type Lang, type StringKey} from '../i18n'
import {formatDate} from '../map/descents'
import {Button} from '../ui/Button'
import {emptyBin, studioBin, trackAction, type Role, type TrackRow} from './api'
import {trackName} from './listModel'
import {actionProblem} from './trackTools'

type T = (key: StringKey) => string

interface ListProps {
  tracks: TrackRow[]
  role: Role
  confirming: boolean
  busy: boolean
  problem: StringKey | null
  t?: T
  lang?: Lang
  onRestore: (id: string) => void
  onEmpty: () => void
  onConfirm: () => void
  onCancel: () => void
}

/** The day a row went into the bin, written out; null when the server sent no time. */
function binnedOn(r: TrackRow, lang: Lang): string | null {
  return typeof r.changed !== 'number' ? null : formatDate(new Date(r.changed * 1000).toISOString().slice(0, 10), lang)
}

function since(r: TrackRow, t: T, lang: Lang): string | null {
  const date = binnedOn(r, lang)
  return date === null ? null : format(t('studio.bin.since'), {date})
}

function lineName(r: TrackRow, t: T, lang: Lang): string {
  if (r.source === 'archive') return r.id
  return [trackName(r, t), r.date, r.resort, since(r, t, lang)].filter(Boolean).join(' · ')
}

export function BinListView({tracks, role, confirming, busy, problem, t: tProp, lang: langProp, onRestore, onEmpty, onConfirm, onCancel}: ListProps) {
  const lang = useLang()
  const t = tProp ?? lang.t
  const code = langProp ?? lang.lang
  return (
    <div className="mx-auto w-full max-w-2xl p-4">
      <h1 className="m-0 mb-3 text-title font-bold text-ink">{t('studio.binTitle')}</h1>
      {problem && <p role="alert" className="m-0 mb-2 text-subhead text-danger">{t(problem)}</p>}
      {tracks.length === 0 && <p className="m-0 text-body text-ink-2">{t('studio.binEmpty')}</p>}
      <ul className="m-0 list-none p-0">
        {tracks.map(r => (
          <li key={r.id} className="flex items-center gap-3 border-b border-separator py-2">
            <span className="min-w-0 flex-1 break-words text-body text-ink">{lineName(r, t, code)}</span>
            <Button variant="plain" small disabled={busy} onClick={() => onRestore(r.id)}>{t('studio.restore')}</Button>
          </li>
        ))}
      </ul>
      {role === 'owner' && tracks.length > 0 && (confirming ? (
        <div className="mt-4 flex flex-col gap-2">
          <p role="alert" className="m-0 text-body text-ink">{format(t('studio.emptyConfirm'), {n: tracks.length})}</p>
          <div className="flex gap-2">
            <Button variant="destructive-confirm" disabled={busy} onClick={onConfirm}>{t('studio.emptyYes')}</Button>
            <Button variant="plain" disabled={busy} onClick={onCancel}>{t('sheet.cancel')}</Button>
          </div>
        </div>
      ) : (
        <Button variant="destructive" className="mt-4" disabled={busy} onClick={onEmpty}>{t('studio.emptyBin')}</Button>
      ))}
    </div>
  )
}

export default function BinView({token, role, onChanged}: {token: string; role: Role; onChanged: () => void}) {
  const [tracks, setTracks] = useState<TrackRow[]>([])
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<StringKey | null>(null)

  const load = async () => {
    const r = await studioBin(token)
    if (r.ok) setTracks(r.data.tracks); else setProblem('studio.failed')
  }
  useEffect(() => { void load() }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (go: () => Promise<{ok: true} | {ok: false; code?: string}>) => {
    setBusy(true); setProblem(null)
    const r = await go()
    if (!r.ok) setProblem(actionProblem(r.code))
    else { await load(); onChanged() }
    setConfirming(false); setBusy(false)
  }
  return <BinListView tracks={tracks} role={role} confirming={confirming} busy={busy} problem={problem}
    onRestore={id => void run(() => trackAction(id, 'restore', {}, token))} onEmpty={() => setConfirming(true)}
    onConfirm={() => void run(() => emptyBin(token))} onCancel={() => setConfirming(false)}/>
}
