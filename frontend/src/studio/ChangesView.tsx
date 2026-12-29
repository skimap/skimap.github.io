// The owner's Recent changes: what the editor, the owner and visitors changed, by day, newest first, with Undo.
import {Fragment, useEffect, useState} from 'react'
import {format, useLang, type Lang, type StringKey} from '../i18n'
import {personLabel} from '../day/person'
import {studioLog, undo, type LogEntry} from './api'
import {DockButton} from './dock'
import {GroupTitle, ListEnd, ListLine} from './lines'

type T = (key: StringKey) => string

const ACTION_TEXT = {
  accept: 'studio.did.accept', bin: 'studio.did.bin', restore: 'studio.act.restore', meta: 'studio.act.meta',
  edits: 'studio.act.edits', put_back: 'studio.act.put_back', report_hide: 'studio.act.report_hide', report_restore: 'studio.act.report_restore',
  report_accept: 'studio.act.report_accept', report_official: 'studio.act.report_official', report_dismiss: 'studio.act.report_dismiss', decide: 'studio.act.decide',
  empty_bin: 'studio.act.empty_bin', import: 'studio.act.import', rebuild: 'studio.act.rebuild', undo: 'studio.act.undo',
  link: 'studio.act.link', merge: 'studio.act.merge', priority: 'studio.act.priority', undo_map: 'studio.act.undo_map',
  name: 'studio.act.name', unname: 'studio.act.unname', reject_name: 'studio.act.reject_name',
  'batch:accept': 'studio.act.batchAccept', 'batch:bin': 'studio.act.batchBin', 'batch:hide': 'studio.act.batchHide', 'batch:official': 'studio.act.batchOfficial',
  'batch:unofficial': 'studio.act.batchUnofficial',
} as const satisfies Record<string, StringKey>
const BATCH_TEXT = {
  accept: {one: 'studio.did.accept', many: 'studio.batch.accept'}, bin: {one: 'studio.did.bin', many: 'studio.batch.bin'}, hide: {one: 'studio.did.hide', many: 'studio.batch.hide'},
  official: {one: 'studio.did.official', many: 'studio.batch.official'}, unofficial: {one: 'studio.did.unofficial', many: 'studio.batch.unofficial'},
} as const satisfies Record<string, {one: StringKey; many: StringKey}>
const ROLE_TEXT = {owner: 'studio.role.owner', editor: 'studio.role.editor', visitor: 'studio.role.visitor'} as const satisfies Record<string, StringKey>
const UNDO_PROBLEM = {
  changed_since: 'studio.err.changed_since', gone: 'studio.err.gone', already_undone: 'studio.err.already_undone',
} as const satisfies Record<string, StringKey>

const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key)
/** Kinds whose target says nothing a person would recognise. */
const NO_TARGET = new Set(['bin', 'archive', 'account', 'passkey', 'google', 'build', 'area_name'])

const BATCH = 'batch:'
/** What happened, in the words of the buttons; with the number of files when there were several. */
export function entryTitle(e: LogEntry, t: T): string {
  const one = e.action.slice(BATCH.length)
  if (e.action.startsWith(BATCH) && e.files && has(BATCH_TEXT, one)) {
    const text = BATCH_TEXT[one as keyof typeof BATCH_TEXT]
    return e.files === 1 ? t(text.one) : format(t(text.many), {n: e.files})
  }
  return has(ACTION_TEXT, e.action) ? t(ACTION_TEXT[e.action as keyof typeof ACTION_TEXT]) : e.action
}
/** What it happened to: a ski day by its skier, a slope section by its word, '' for what a person would not recognise. */
export function entryTarget(e: LogEntry, t: T): string {
  if (e.kind === 'tracks' && !e.action.startsWith(BATCH) && e.files && e.files > 1) return format(t('studio.log.files'), {n: e.files})
  if (NO_TARGET.has(e.kind) || e.target === '') return ''
  if (e.kind === 'segment' || e.kind === 'decision') return t('reports.segment')
  if (e.person) return personLabel(e.person, t) ?? ''
  return e.target.startsWith('day-') ? t('studio.skiDay') : e.target
}

/** "{name} ({role})", or the role and the last six characters of the account without a name */
export function whoLabel(e: LogEntry, t: T): string {
  const role = has(ROLE_TEXT, e.role) ? t(ROLE_TEXT[e.role]) : e.role
  return e.name ? `${e.name} (${role.toLowerCase()})` : `${role} …${e.who}`
}

export function undoProblem(code: string | undefined): StringKey {
  return code !== undefined && has(UNDO_PROBLEM, code) ? UNDO_PROBLEM[code as keyof typeof UNDO_PROBLEM] : 'studio.failed'
}

const two = (n: number) => String(n).padStart(2, '0')
const timeText = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`
/** The day of a change in local time: today, yesterday, else its date, with the year when it is not this one. */
export function dayTitle(d: Date, now: Date, lang: Lang, t: T): string {
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000)
  if (days === 0) return t('owner.backup.dayToday')
  if (days === 1) return t('owner.backup.dayYesterday')
  return d.toLocaleDateString(lang === 'hu' ? 'hu-HU' : 'en-GB', {month: 'long', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? {year: 'numeric'} : {})})
}

interface Problem { text: StringKey; /** the line it is about, or where the list goes on */ at: number | 'end' }

/** The owner's Recent changes: loads the log, pages back, and undoes a line. */
export default function ChangesView({token, onChanged}: {token: string; onChanged: () => void}) {
  const {t, lang} = useLang()
  const [entries, setEntries] = useState<LogEntry[] | null>(null)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)

  /** The next older page, or the first one. */
  const load = async () => {
    setBusy(true); setProblem(null)
    const r = await studioLog(entries?.[entries.length - 1]?.id ?? null, token)
    if (r.ok) { setEntries([...entries ?? [], ...r.data.entries]); setMore(r.data.more) } else setProblem({text: 'studio.failed', at: 'end'})
    setBusy(false)
  }
  useEffect(() => { void load() }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  const onUndo = async (id: number) => {
    setBusy(true); setProblem(null)
    const r = await undo(id, token)
    if (!r.ok) setProblem({text: undoProblem(r.code), at: id})
    else {
      // The first page again for the new line; what was read below it stays, so the undone line keeps its place.
      const first = await studioLog(null, token)
      const fresh = first.ok ? first.data.entries : []
      const last = fresh[fresh.length - 1]?.id ?? Infinity
      setEntries(prev => [...fresh, ...(prev ?? []).filter(e => e.id < last)].map(e => e.id === id ? {...e, undone: true} : e))
      onChanged()
    }
    setBusy(false)
  }

  const now = new Date()
  const days: {title: string; entries: LogEntry[]}[] = []
  for (const e of entries ?? []) {
    const title = dayTitle(new Date(e.at * 1000), now, lang, t)
    if (days[days.length - 1]?.title === title) days[days.length - 1].entries.push(e)
    else days.push({title, entries: [e]})
  }
  return (
    <section aria-label={t('studio.changes')} aria-busy={busy}>
      <h2 className="m-0 px-4 pb-2.5 pt-5 text-headline font-bold text-ink">{t('studio.changes')}</h2>
      {entries?.length === 0 && <p className="m-0 px-4 text-callout text-ink-2">{t('studio.log.empty')}</p>}
      {days.map(d => (
        <Fragment key={d.entries[0].id}>
          <GroupTitle text={d.title}/>
          <ul className="m-0 list-none p-0">
            {d.entries.map(e => {
              const title = entryTitle(e, t), target = entryTarget(e, t)
              return (
                <ListLine key={e.id} title={title} about={[target, timeText(new Date(e.at * 1000)), whoLabel(e, t)]}
                  problem={problem?.at === e.id ? t(problem.text) : null}>
                  {e.undone ? <span className="shrink-0 px-3.5 text-subhead text-ink-2">{t('studio.undone')}</span>
                    : e.undoable && <DockButton kind="plain" small text={t('studio.undo')} label={`${t('studio.undo')}: ${[title, target].filter(Boolean).join(', ')}`} disabled={busy} onClick={() => void onUndo(e.id)}/>}
                </ListLine>
              )
            })}
          </ul>
        </Fragment>
      ))}
      <ListEnd problem={problem?.at === 'end' ? t(problem.text) : null}>
        {problem?.at === 'end' ? <DockButton text={t('studio.retry')} disabled={busy} onClick={() => void load()}/>
          : more && <DockButton text={t('studio.more')} disabled={busy} onClick={() => void load()}/>}
      </ListEnd>
    </section>
  )
}
