// The studio: a laptop-first page for reviewing ski tracks and slope sections. This file holds the
// sign-in gate, loading and the header; the map and editing panes arrive with later tasks.
import {useCallback, useEffect, useMemo, useState} from 'react'
import {getToken, passkeyLogin, passkeyRegister, setToken, type AuthResult} from '../day/auth'
import {logout, me, type ReportedItem} from '../day/client'
import {pushOffOnSignOut} from '../day/push'
import {signInProblem} from '../components/SignInSheet'
import {useLang} from '../i18n'
import {loadManifest, type Manifest} from '../map/manifest'
import {Button} from '../ui/Button'
import {PasskeyIcon} from '../ui/icons'
import {studioDecisions, studioReports, studioResorts, type DecisionRow, type ResortCount, type Role} from './api'
import {builtIsoOf, loadStudioData, type StudioData} from './data'
import {parseStudioHash, studioHash, type StudioRoute} from './hash'
import {ResortListView, resortRows} from './ResortList'
import BinView from './BinView'
import ChangesView from './ChangesView'
import MapBuild from './MapBuild'
import ResortView from './ResortView'
import {loadTownSources, resortTowns} from './resortTowns'
import {segmentCounts, segmentTodo} from './segTodo'

export type GateState = 'signed_out' | 'not_staff' | 'failed'
type Problem = ReturnType<typeof signInProblem>

const PROBLEM_TEXT = {
  unsupported: 'day.signIn.unsupported', offline: 'day.signIn.offline', failed: 'day.signIn.failed', noKey: 'day.signIn.noKey', notVerified: 'day.signIn.notVerified',
} as const
const ROLE_TEXT = {owner: 'studio.role.owner', editor: 'studio.role.editor'} as const

interface GateProps {
  state: GateState
  accountId: string
  problem: Problem | null
  busy: boolean
  onSignIn: () => void
  onCreate: () => void
}

/** What the page shows before the studio itself: sign in, not allowed yet, or a load that failed. */
export function GateView({state, accountId, problem, busy, onSignIn, onCreate}: GateProps) {
  const {t} = useLang()
  return (
    <main className="mx-auto flex min-h-full max-w-md flex-col justify-center p-6">
      <h1 className="m-0 text-title text-ink">{t('studio.title')}</h1>
      {state === 'signed_out' && (
        <>
          <Button full className="mt-4 py-3" disabled={busy} onClick={onSignIn}>
            <span className="inline-flex items-center justify-center gap-2"><span className="shrink-0"><PasskeyIcon size={24}/></span>{t('day.signIn.passkey')}</span>
          </Button>
          <Button variant="plain" full className="mt-2 py-3" disabled={busy} onClick={onCreate}>{t('day.signIn.create')}</Button>
          <p className="m-0 mt-3 text-subhead text-ink-2">{t('day.signIn.kept')}</p>
          {problem && problem.problem && (
            <p role="alert" className="m-0 mt-2 text-subhead text-danger">{t(PROBLEM_TEXT[problem.problem])}
              {problem.problem === 'failed' && problem.detail && <span className="block text-footnote text-ink-2">{t('day.signIn.code')} {problem.detail}</span>}
            </p>
          )}
        </>
      )}
      {state === 'not_staff' && (
        <>
          <p className="mt-4 text-body text-ink">{t('studio.notStaff')}</p>
          <p className="m-0 text-footnote text-ink-2">{t('account.id')}</p>
          <p className="m-0 select-all break-all text-body font-semibold text-ink">{accountId}</p>
        </>
      )}
      {state === 'failed' && (
        <>
          <p role="alert" className="mt-4 text-body text-danger">{t('studio.loadFailed')}</p>
          <Button full className="mt-2 py-3" onClick={onSignIn}>{t('studio.retry')}</Button>
        </>
      )}
    </main>
  )
}

interface Loaded {
  manifest: Manifest
  data: StudioData
  resorts: ResortCount[]
  decisions: DecisionRow[]
  reports: ReportedItem[]
}

type Session =
  | {phase: 'checking'}
  | {phase: 'signed_out'}
  | {phase: 'not_staff'; id: string}
  | {phase: 'failed'}
  | {phase: 'ready'; id: string; role: Role; loaded: Loaded}

export async function loadAll(token: string): Promise<Session> {
  const who = await me(token)
  if (!who.ok) return who.status === 401 || who.status === 403 ? {phase: 'signed_out'} : {phase: 'failed'}
  const role: Role | null = who.data.owner ? 'owner' : who.data.editor ? 'editor' : null
  if (role === null) return {phase: 'not_staff', id: who.data.id}
  try {
    const [manifest, resorts, decisions, reports] = await Promise.all([
      loadManifest(), studioResorts(token), studioDecisions(token), studioReports(token)])
    for (const r of [resorts, decisions, reports]) {
      if (!r.ok && (r.status === 401 || r.status === 403)) return {phase: 'signed_out'}
    }
    if (!resorts.ok || !decisions.ok || !reports.ok) return {phase: 'failed'}
    const data = await loadStudioData(manifest)
    return {phase: 'ready', id: who.data.id, role, loaded: {
      manifest, data, resorts: resorts.data.resorts, decisions: decisions.data.decisions, reports: reports.data.reported}}
  } catch {
    return {phase: 'failed'}
  }
}

/** The parts of the studio that a change can alter, fetched again; null when any call fails. */
export async function reloadLive(token: string): Promise<Pick<Loaded, 'resorts' | 'reports' | 'decisions'> | null> {
  const [resorts, reports, decisions] = await Promise.all([studioResorts(token), studioReports(token), studioDecisions(token)])
  if (!resorts.ok || !reports.ok || !decisions.ok) return null
  return {resorts: resorts.data.resorts, reports: reports.data.reported, decisions: decisions.data.decisions}
}

function useHashRoute(): [StudioRoute, (r: StudioRoute) => void] {
  const [route, setRoute] = useState(() => parseStudioHash(location.hash))
  useEffect(() => {
    const on = () => setRoute(parseStudioHash(location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = useCallback((r: StudioRoute) => { location.hash = studioHash(r) }, [])
  return [route, go]
}

/** The server side of signing out: this device off the notifications (that needs the token), then the session. */
export async function endSession(token: string): Promise<void> {
  await pushOffOnSignOut(token)
  await logout(token)
}

export default function StudioApp() {
  const {t} = useLang()
  const [token, setLocal] = useState<string | null>(getToken)
  const [session, setSession] = useState<Session>(() => token ? {phase: 'checking'} : {phase: 'signed_out'})
  const [attempt, setAttempt] = useState(0)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [busy, setBusy] = useState(false)
  const [offerCreate, setOfferCreate] = useState(false)
  const [query, setQuery] = useState('')
  const [undoSentFor, setUndoSentFor] = useState<string | null>(null)
  const [route, go] = useHashRoute()

  // The owner's list of changes is not for the editor: a pasted #changes link sends them to the list.
  useEffect(() => {
    if (session.phase === 'ready' && session.role !== 'owner' && route.view === 'changes') go({view: 'list'})
  }, [session, route, go])

  useEffect(() => {
    if (!token) { setSession({phase: 'signed_out'}); return }
    let live = true
    setSession({phase: 'checking'})
    void loadAll(token).then(s => {
      if (!live) return
      if (s.phase === 'signed_out') { setToken(null); setLocal(null) }
      setSession(s)
    })
    return () => { live = false }
  }, [token, attempt])

  const accept = (r: AuthResult) => {
    if (r.ok) { setToken(r.token); setLocal(r.token); setProblem(null); return }
    setProblem(signInProblem(r.code))
  }
  const signIn = async () => {
    setBusy(true); setProblem(null)
    const r = await passkeyLogin()
    if (!r.ok && (r.code === 'cancelled' || r.code === 'unknown_credential')) {
      setOfferCreate(true)
      if (r.code === 'unknown_credential') setProblem({problem: 'noKey', detail: null})
    } else accept(r)
    setBusy(false)
  }
  const create = async () => {
    setBusy(true); setProblem(null)
    const r = await passkeyRegister()
    if (r.ok || (r.code !== 'cancelled' && r.code !== 'unknown_credential')) accept(r)
    setBusy(false)
  }
  const signOut = async () => {
    const t0 = getToken()
    setToken(null); setLocal(null)
    if (t0) await endSession(t0)
  }

  const ready = session.phase === 'ready' ? session : null
  const todo = useMemo(() => {
    if (!ready) return null
    const {manifest, data, decisions, reports} = ready.loaded
    const builtIso = builtIsoOf(manifest, data)
    return {builtIso, items: segmentTodo(data, decisions, reports, builtIso, manifest.version, manifest.segments)}
  }, [ready])
  const rows = useMemo(() => ready && todo ? resortRows(ready.loaded.resorts, segmentCounts(todo.items)) : [], [ready, todo])

  const resortNames = useMemo(() => ready ? ready.loaded.resorts.flatMap(r => r.resort ? [r.resort] : []) : [], [ready])
  // The towns come after the studio is up: they only add to what the search finds.
  const manifest = ready?.loaded.manifest
  const [townSources, setTownSources] = useState<Awaited<ReturnType<typeof loadTownSources>>>(null)
  useEffect(() => {
    if (!manifest) return
    let live = true
    void loadTownSources(manifest).then(s => { if (live) setTownSources(s) })
    return () => { live = false }
  }, [manifest])
  const towns = useMemo(() => resortTowns(rows.flatMap(r => r.resort ? [r.resort] : []), townSources?.centres ?? [], townSources?.areas ?? []), [rows, townSources])
  /** After a change in a resort: the counts and the report list come from the server again. */
  const refreshCounts = async () => {
    if (!token) return
    const live = await reloadLive(token)
    if (!live) return
    setSession(s => s.phase === 'ready' ? {...s, loaded: {...s.loaded, ...live}} : s)
  }

  if (session.phase === 'checking') return <div className="p-6 text-subhead text-ink-2" aria-busy="true"/>
  if (session.phase === 'signed_out') {
    return <GateView state="signed_out" accountId="" problem={problem} busy={busy} onSignIn={offerCreate ? create : signIn} onCreate={create}/>
  }
  if (session.phase === 'not_staff') {
    return <GateView state="not_staff" accountId={session.id} problem={null} busy={false} onSignIn={() => {}} onCreate={() => {}}/>
  }
  if (session.phase === 'failed') {
    return <GateView state="failed" accountId="" problem={null} busy={false} onSignIn={() => setAttempt(n => n + 1)} onCreate={() => {}}/>
  }

  return (
    <div className="flex h-dvh flex-col bg-surface text-ink">
      {/* An open resort has the whole window; its list leads back here. */}
      {route.view !== 'resort' && <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-separator px-4 py-2">
        <button type="button" onClick={() => go({view: 'list'})} className="min-h-[44px] text-title font-semibold text-ink">{t('studio.title')}</button>
        <span className="text-subhead text-ink-2">{t(ROLE_TEXT[session.role])}</span>
        <nav className="ml-auto flex flex-wrap items-center gap-2">
          {session.role === 'owner' && <Button variant="plain" small onClick={() => go({view: 'changes'})}>{t('studio.changes')}</Button>}
          <Button variant="plain" small onClick={() => go({view: 'bin'})}>{t('studio.binTitle')}</Button>
          <Button variant="plain" small onClick={() => void signOut()}>{t('day.signOut')}</Button>
        </nav>
      </header>}
      <main className={`flex min-h-0 flex-1 flex-col ${route.view === 'resort' ? 'overflow-hidden' : 'overflow-auto md:flex-row'}`}>
        {route.view === 'list' && (
          <div className="min-w-0 flex-1">
            <MapBuild token={token!} manifest={session.loaded.manifest} sentFor={undoSentFor} onSent={setUndoSentFor}/>
            <ResortListView rows={rows} towns={towns} query={query} onQuery={setQuery} onOpen={resort => go({view: 'resort', resort})}/>
          </div>
        )}
        {route.view === 'resort' && todo && (
          <ResortView key={route.resort ?? '\u0000unknown'} token={token!} manifest={session.loaded.manifest} data={session.loaded.data} decisions={session.loaded.decisions}
            segItems={todo.items} builtIso={todo.builtIso} resort={route.resort} resortNames={resortNames} towns={towns} reports={session.loaded.reports}
            onDecisions={decisions => setSession(s => s.phase === 'ready' ? {...s, loaded: {...s.loaded, decisions}} : s)}
            onChanged={() => void refreshCounts()} onBack={() => go({view: 'list'})}/>
        )}
        {route.view === 'changes' && session.role === 'owner' && <ChangesView token={token!} onChanged={() => void refreshCounts()}/>}
        {route.view === 'bin' && <BinView token={token!} role={session.role} onChanged={() => void refreshCounts()}/>}
      </main>
    </div>
  )
}
