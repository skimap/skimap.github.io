import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {buildState, pushKey, startBuild, type BuildInfo, type DayResult} from '../day/client'
import {disablePush, enablePush, ownerPushOn, pushSupport, type PushSupport} from '../day/push'
import {Button} from '../ui/Button'
import {ListRow} from '../ui/List'
import {SwitchRow} from '../ui/SwitchRow'
import BackupRow from './BackupRow'
import UploadLimit from './UploadLimit'

/** The latest build, or what went wrong asking GitHub (via the day server), or not asked yet. */
export type BuildView = BuildInfo | 'github_failed' | 'no_token' | 'loading'

const POLL_MS = 30_000

/** Local HH:MM of an ISO time; the current time when the server sent none. */
function clock(iso: string | null, now: Date): string {
  const d = iso ? new Date(iso) : now
  const x = Number.isNaN(d.getTime()) ? now : d
  return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`
}

/** One line for the Map build row. */
export function buildLine(b: BuildView, t: (k: StringKey) => string, now: Date): string {
  if (b === 'loading') return '…'
  if (b === 'no_token') return t('owner.build.noToken')
  if (b === 'github_failed') return t('owner.build.github')
  switch (b.state) {
    case 'done': return format(t('owner.build.done'), {time: clock(b.finished, now)})
    case 'failed': return format(t('owner.build.failed'), {time: clock(b.finished, now)})
    case 'running': return format(t('owner.build.running'), {time: clock(b.started, now)})
    case 'queued': return t('owner.build.queued')
    default: return t('owner.build.none')
  }
}

/** The Map update row: what GitHub last said, and whether it has just refused a start. */
export interface BuildRow { build: BuildView; refused: boolean }

/** A new answer about the build. A refusal is older than it, so it is no longer said. */
export const polled = (build: BuildView): BuildRow => ({build, refused: false})

// A start of ours ends the pause. The map's manifest is read once per page load and still says paused,
// so this is kept for the page, not for one opening of Account.
let pauseEnded = false
/** Automatic updates still wait, as far as this page knows. */
export const stillPaused = (paused: boolean) => paused && !pauseEnded

/** What the answer to a start does to the row. A refused one asks GitHub first and says why after,
 * because that poll would clear it. */
export async function afterStart(r: DayResult<unknown>, load: () => Promise<void>, set: (f: (row: BuildRow) => BuildRow) => void) {
  if (r.ok) {
    pauseEnded = true
    set(() => polled({state: 'queued', started: null, finished: null})) // the next poll says more
  } else if (r.status === 409) {
    await load()
    set(row => ({...row, refused: true}))
  } else {
    set(() => polled(r.status === 503 && r.code === 'no_token' ? 'no_token' : 'github_failed'))
  }
}

interface ViewProps {
  build: BuildView
  support: PushSupport
  on: boolean
  /** The browser's permission for notifications is "denied". */
  blocked: boolean
  /** The day server has no push key. */
  serverOff: boolean
  /** Turning the switch on or off is in progress. */
  busy: boolean
  failed?: boolean
  /** The server has not said whether the switch is on. */
  unknown?: boolean
  offFailed?: boolean
  /** Automatic builds wait: the map was put back. */
  paused?: boolean
  /** The server refused the last start because a build or an undo is under way. */
  refused?: boolean
  onRebuild: () => void
  onPush: (on: boolean) => void
  now: Date
  /** The Backup row, between the map build and the switch. */
  backup?: ReactNode
}

const running = (b: BuildView) => typeof b === 'object' && (b.state === 'queued' || b.state === 'running')

/** Build polls are slow; one that started before a successful "Rebuild" must not overwrite what that said. */
export function pollGuard() {
  let epoch = 0
  return {begin: () => epoch, started: () => { epoch++ }, stale: (began: number) => began !== epoch}
}

/** The owner's rows in Account: the map build, the backups and the upload notification switch. */
export function OwnerToolsView({build, support, on, blocked, serverOff, busy, failed, unknown, offFailed, paused, refused, onRebuild, onPush, now, backup}: ViewProps) {
  const {t} = useLang()
  const hint = offFailed ? t('push.offFailed') : support === 'install' ? t('owner.push.install') : support === 'unsupported' ? t('owner.push.unsupported')
    : serverOff ? t('owner.pushServerOff') : blocked ? t('owner.push.blocked') : failed ? t('owner.push.failed') : undefined
  const usable = support === 'ok' && !serverOff && !blocked
  return (
    <>
      <div data-testid="owner-build">
        <ListRow title={t('owner.build')} value={buildLine(build, t, now)}/>
        {paused && <p className="m-0 px-4 pt-2 text-footnote text-ink-2">{t('owner.build.paused')}</p>}
        {refused && !running(build) && <p role="alert" className="m-0 px-4 pt-2 text-footnote text-danger">{t('studio.map.busy')}</p>}
        <div className="px-4 pb-3">
          <Button variant="secondary" full data-testid="owner-rebuild" disabled={running(build)} onClick={onRebuild}>{t('owner.rebuild')}</Button>
        </div>
      </div>
      {backup}
      <div data-testid="owner-push" className="px-4">
        <SwitchRow label={t('owner.push')} checked={on} onChange={onPush} detail={hint} disabled={busy || unknown || (!usable && !on)}/>
      </div>
    </>
  )
}

/** Account → Running the site: the warning about the upload limit, the map build, the backups and the upload notifications. Asks the build every 30 s while mounted. */
export default function OwnerTools({token, paused = false}: {token: string; paused?: boolean}) {
  const [{build, refused}, setRow] = useState<BuildRow>(() => polled('loading'))
  const [support] = useState<PushSupport>(() => typeof window === 'undefined' ? 'unsupported' : pushSupport(navigator as never, window))
  const [on, setOn] = useState<boolean | null>(false) // null: the server did not say
  const [offFailed, setOffFailed] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [serverOff, setServerOff] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const live = useRef(true)
  const guard = useRef(pollGuard())

  const load = useCallback(async () => {
    const began = guard.current.begin()
    const r = await buildState(token)
    if (!live.current || guard.current.stale(began)) return
    setRow(polled(r.ok ? r.data : r.status === 503 && r.code === 'no_token' ? 'no_token' : 'github_failed'))
  }, [token])
  useEffect(() => {
    live.current = true
    void load()
    const timer = setInterval(() => { void load() }, POLL_MS)
    return () => { live.current = false; clearInterval(timer) }
  }, [load])
  useEffect(() => {
    if (support !== 'ok') return
    void ownerPushOn(token).then(v => { if (live.current) setOn(v) })
    setBlocked(typeof Notification !== 'undefined' && Notification.permission === 'denied')
    void pushKey(token).then(r => { if (live.current && !r.ok && r.code === 'no_push') setServerOff(true) })
  }, [support, token])

  const rebuild = () => {
    setRow(row => ({...row, refused: false}))
    void startBuild(token).then(async r => {
      if (!live.current) return
      if (r.ok) guard.current.started()
      await afterStart(r, load, setRow)
    })
  }
  const push = (want: boolean) => {
    setBusy(true); setFailed(false); setOffFailed(false)
    void (async () => {
      if (want) {
        const r = await enablePush(token, 'owner')
        if (!live.current) return
        setOn(r === 'on')
        if (r === 'denied') setBlocked(true)
        if (r === 'failed') setFailed(true)
      } else {
        const off = await disablePush(token, 'owner')
        if (live.current) { setOn(!off); setOffFailed(!off) }
      }
      if (live.current) setBusy(false)
    })()
  }
  return <><UploadLimit token={token}/><OwnerToolsView build={build} support={support} on={on === true} unknown={on === null} offFailed={offFailed} blocked={blocked} serverOff={serverOff} busy={busy} failed={failed}
                         paused={stillPaused(paused)} refused={refused}
                         onRebuild={rebuild} onPush={push} now={new Date()} backup={<BackupRow token={token}/>}/></>
}
