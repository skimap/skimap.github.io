// The bin: tracks moved out of the way. Both roles can restore; only the owner can empty it for good.
import {useEffect, useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {BinIcon} from '../ui/icons'
import {emptyBin, studioBin, trackAction, type Role, type TrackRow} from './api'
import {DockButton} from './dock'
import {ListEnd, ListLine} from './lines'
import {shortDate, trackName} from './listModel'
import {actionProblem} from './trackTools'

const two = (n: number) => String(n).padStart(2, '0')
/** The local day of a time in epoch seconds, YYYY-MM-DD. */
const localDay = (at: number) => { const d = new Date(at * 1000); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` }

export default function BinView({token, role, onChanged}: {token: string; role: Role; onChanged: () => void}) {
  const {t, lang} = useLang()
  const [tracks, setTracks] = useState<TrackRow[] | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  /** what went wrong, and at which file; null: with the whole bin */
  const [problem, setProblem] = useState<{text: StringKey; at: string | null} | null>(null)

  const load = async () => {
    const r = await studioBin(token)
    if (r.ok) { setTracks(r.data.tracks); setProblem(null) } else setProblem({text: 'studio.failed', at: null})
  }
  useEffect(() => { void load() }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (at: string | null, go: () => Promise<{ok: true} | {ok: false; code?: string}>) => {
    setBusy(true); setProblem(null)
    const r = await go()
    if (!r.ok) setProblem({text: actionProblem(r.code), at})
    else { await load(); onChanged() }
    setConfirming(false); setBusy(false)
  }
  /** The day of the file, its resort, and since when it is in the bin. */
  const about = (r: TrackRow) => {
    const since = typeof r.changed === 'number' ? shortDate(localDay(r.changed), lang) : null
    return [shortDate(r.date, lang) ?? t('studio.list.noDate'), r.resort, since && format(t('studio.bin.since'), {date: since})].filter(Boolean).join(' · ')
  }
  const all = problem?.at === null ? t(problem.text) : null
  return (
    <section aria-label={t('studio.binTitle')} aria-busy={tracks === null && !problem} className="pt-2">
      {tracks?.length === 0 && <p className="m-0 px-4 py-3 text-callout text-ink-2">{t('studio.binEmpty')}</p>}
      <ul className="m-0 list-none p-0">
        {tracks?.map(r => (
          <ListLine key={r.id} title={trackName(r, t)} about={about(r)} problem={problem?.at === r.id ? t(problem.text) : null}>
            <DockButton kind="plain" small text={t('studio.restore')} label={`${t('studio.restore')}: ${trackName(r, t)}`} disabled={busy}
              onClick={() => void run(r.id, () => trackAction(r.id, 'restore', {}, token))}/>
          </ListLine>
        ))}
      </ul>
      {(all || (role === 'owner' && !!tracks?.length)) && (
        <ListEnd problem={all}>
          {tracks === null ? <DockButton text={t('studio.retry')} onClick={() => void load()}/> : role === 'owner' && tracks.length > 0 && (confirming ? (
            <>
              <p role="alert" className="m-0 text-callout text-ink">{format(t('studio.emptyConfirm'), {n: tracks.length})}</p>
              <div className="flex flex-wrap gap-2">
                <DockButton kind="cut" text={t('studio.emptyYes')} disabled={busy} onClick={() => void run(null, () => emptyBin(token))}/>
                <DockButton kind="plain" text={t('studio.cancel')} disabled={busy} onClick={() => setConfirming(false)}/>
              </div>
            </>
          ) : <DockButton kind="bad" icon={<BinIcon size={20}/>} text={t('studio.emptyBin')} disabled={busy} onClick={() => setConfirming(true)}/>)}
        </ListEnd>
      )}
    </section>
  )
}
