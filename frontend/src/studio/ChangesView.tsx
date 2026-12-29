// The owner's Recent changes: what the editor, the owner and visitors changed, newest first, with Undo.
import {useEffect, useState} from 'react'
import {useLang, type StringKey} from '../i18n'
import {personLabel} from '../day/person'
import {Button} from '../ui/Button'
import {studioLog, undo, type LogEntry} from './api'

type T = (key: StringKey) => string

const ACTION_TEXT = {
  accept: 'studio.act.accept', bin: 'studio.act.bin', restore: 'studio.act.restore', meta: 'studio.act.meta',
  edits: 'studio.act.edits', report_hide: 'studio.act.report_hide', report_restore: 'studio.act.report_restore',
  report_accept: 'studio.act.report_accept', report_official: 'studio.act.report_official', report_dismiss: 'studio.act.report_dismiss', decide: 'studio.act.decide',
  empty_bin: 'studio.act.empty_bin', import: 'studio.act.import', rebuild: 'studio.act.rebuild', undo: 'studio.act.undo',
  link: 'studio.act.link', merge: 'studio.act.merge', priority: 'studio.act.priority', undo_map: 'studio.act.undo_map',
  name: 'studio.act.name', unname: 'studio.act.unname', reject_name: 'studio.act.reject_name',
  'batch:accept': 'studio.act.batchAccept', 'batch:bin': 'studio.act.batchBin', 'batch:hide': 'studio.act.batchHide', 'batch:official': 'studio.act.batchOfficial',
  'batch:unofficial': 'studio.act.batchUnofficial',
} as const satisfies Record<string, StringKey>
const ROLE_TEXT = {owner: 'studio.role.owner', editor: 'studio.role.editor', visitor: 'studio.role.visitor'} as const satisfies Record<string, StringKey>
const UNDO_PROBLEM = {
  changed_since: 'studio.err.changed_since', gone: 'studio.err.gone', already_undone: 'studio.err.already_undone',
} as const satisfies Record<string, StringKey>

const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key)
/** Kinds whose target says nothing a person would recognise. */
const NO_TARGET = new Set(['bin', 'archive', 'account', 'passkey', 'google', 'build', 'area_name'])

/** "{what happened} · {what it happened to}": a ski day by its skier, a slope section by its word, no target for the rest. */
export function describeEntry(e: LogEntry, t: T): string {
  const action = has(ACTION_TEXT, e.action) ? t(ACTION_TEXT[e.action as keyof typeof ACTION_TEXT]) : e.action
  let target = ''
  if (NO_TARGET.has(e.kind) || e.target === '') target = ''
  else if (e.kind === 'segment' || e.kind === 'decision') target = t('reports.segment')
  else if (e.person) target = personLabel(e.person, t) ?? ''
  else if (e.target.startsWith('day-')) target = t('studio.skiDay')
  else target = e.target
  return target ? `${action} · ${target}` : action
}

/** "{role} · {name}", or the last six characters of the account without a name */
export function whoLabel(e: LogEntry, t: T): string {
  const role = has(ROLE_TEXT, e.role) ? t(ROLE_TEXT[e.role]) : e.role
  return `${role} · ${e.name ?? `…${e.who}`}`
}

export function undoProblem(code: string | undefined): StringKey {
  return code !== undefined && has(UNDO_PROBLEM, code) ? UNDO_PROBLEM[code as keyof typeof UNDO_PROBLEM] : 'studio.failed'
}

const two = (n: number) => String(n).padStart(2, '0')
/** Local HH:MM for today, else YYYY-MM-DD HH:MM. */
export function timeLabel(at: number, now: Date): string {
  const d = new Date(at * 1000)
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`
  const same = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  return same ? hm : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${hm}`
}

interface ListProps {
  entries: LogEntry[]
  more: boolean
  busyId: number | null
  problem: StringKey | null
  now: Date
  t?: T
  onUndo: (id: number) => void
  onMore: () => void
}

export function ChangesListView({entries, more, busyId, problem, now, t: tProp, onUndo, onMore}: ListProps) {
  const lang = useLang()
  const t = tProp ?? lang.t
  return (
    <div className="mx-auto w-full max-w-2xl p-4">
      <h1 className="m-0 mb-3 text-title font-bold text-ink">{t('studio.changes')}</h1>
      {problem && <p role="alert" className="m-0 mb-2 text-subhead text-danger">{t(problem)}</p>}
      <ul className="m-0 list-none p-0">
        {entries.map(e => (
          <li key={e.id} className="flex items-center gap-3 border-b border-separator py-2">
            <div className="min-w-0 flex-1">
              <div className="text-body text-ink">{describeEntry(e, t)}</div>
              <div className="text-footnote text-ink-2">{whoLabel(e, t)} · {timeLabel(e.at, now)}</div>
            </div>
            {e.undone && <span className="text-subhead text-ink-2">{t('studio.undone')}</span>}
            {e.undoable && !e.undone && (
              <Button variant="plain" small data-testid={`undo-${e.id}`} disabled={busyId !== null} onClick={() => onUndo(e.id)}>
                {t('studio.undo')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {more && <Button variant="plain" className="mt-3" onClick={onMore}>{t('studio.more')}</Button>}
    </div>
  )
}

/** The owner's Recent changes: loads the log, pages back, and undoes a line. */
export default function ChangesView({token, onChanged}: {token: string; onChanged: () => void}) {
  const [entries, setEntries] = useState<LogEntry[]>([])
  const [more, setMore] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [problem, setProblem] = useState<StringKey | null>(null)

  const load = async (before: number | null, replace: boolean) => {
    const r = await studioLog(before, token)
    if (!r.ok) { setProblem('studio.failed'); return }
    setEntries(prev => replace ? r.data.entries : [...prev, ...r.data.entries])
    setMore(r.data.more)
  }
  useEffect(() => { void load(null, true) }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  const onUndo = async (id: number) => {
    setBusyId(id); setProblem(null)
    const r = await undo(id, token)
    if (!r.ok) setProblem(undoProblem(r.code))
    else { await load(null, true); onChanged() }
    setBusyId(null)
  }
  const onMore = () => { const last = entries[entries.length - 1]; if (last) void load(last.id, false) }
  return <ChangesListView entries={entries} more={more} busyId={busyId} problem={problem} now={new Date()} onUndo={id => void onUndo(id)} onMore={onMore}/>
}
