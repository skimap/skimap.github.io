import {useEffect, useMemo, useRef, useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {getPriority, setPriority} from '../day/client'
import {loadEuAreas, type EuArea} from '../map/euAreas'
import {placeName} from '../resort/places'
import {areaStates, loadEuStatus, type AreaState, type EuStatus} from '../map/euStatus'
import {Button} from '../ui/Button'
import {ListGroup} from '../ui/List'
import SkiAreaSelector from './SkiAreaSelector'
import {addArea, commit, moveUp, removeAt} from './priorityOps'

export interface PriorityRow {
  id: string
  /** The area's name, or the raw id when areas.json does not know it. */
  name: string
  country: string | null
  states: {sun: AreaState; shade: AreaState} | null
}

/** One row per listed id, in the list's order. */
export function rowsFor(ids: string[], areas: Map<string, EuArea>, status: EuStatus | null, called: (a: EuArea) => string = a => a.name): PriorityRow[] {
  return ids.map(id => {
    const a = areas.get(id)
    return {id, name: a ? called(a) : id, country: a?.country ?? null, states: areaStates(status, id)}
  })
}

const STATE_KEY: Record<AreaState, StringKey> = {done: 'owner.first.done', waiting: 'owner.first.waiting', failed: 'owner.first.failed'}

/** "Sun: done · Terrain shading: waiting", or the line saying the status comes later. */
export function statusLine(states: PriorityRow['states'], t: (k: StringKey) => string): string {
  if (!states) return t('owner.first.noStatus')
  return format(t('owner.first.status'), {sun: t(STATE_KEY[states.sun]), shade: t(STATE_KEY[states.shade])})
}

interface ViewProps {
  rows: PriorityRow[]
  saveFailed: boolean
  loadFailed: boolean
  onUp: (i: number) => void
  onRemove: (i: number) => void
  onAdd: (id: string) => void
  euAreasUrl?: string
}

/** The owner's "Get these first" list: rows with status and buttons, then the area search. */
export function PriorityListView({rows, saveFailed, loadFailed, onUp, onRemove, onAdd, euAreasUrl}: ViewProps) {
  const {t} = useLang()
  if (loadFailed) return (
    <div data-testid="owner-first" className="flex flex-col gap-3">
      <p role="alert" className="m-0 px-4 text-subhead font-semibold text-danger">{t('reports.loadFailed')}</p>
    </div>
  )
  return (
    <div data-testid="owner-first" className="flex flex-col gap-3">
      <ListGroup label={t('owner.first')}>
        {rows.length === 0 && <p className="m-0 px-4 py-3 min-h-[44px] text-subhead text-ink-2">{t('owner.first.none')}</p>}
        {rows.map((r, i) => (
          <div key={r.id} data-testid="owner-first-row" className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 min-h-[44px]">
            <div className="flex-1 min-w-[10rem]">
              <div className="text-body text-ink break-words">{r.name}{r.country && <span className="text-ink-2"> · {r.country}</span>}</div>
              <div className="text-footnote text-ink-2">{statusLine(r.states, t)}</div>
            </div>
            <div className="flex items-center gap-1">
              {i > 0 && <Button variant="plain" small onClick={() => onUp(i)}>{t('owner.first.up')}</Button>}
              <Button variant="plain" small onClick={() => onRemove(i)}>{t('owner.first.remove')}</Button>
            </div>
          </div>
        ))}
      </ListGroup>
      <p className="m-0 px-4 text-footnote text-ink-2">{t('owner.first.hint')}</p>
      {saveFailed && <p role="alert" className="m-0 px-4 text-subhead font-semibold text-danger">{t('owner.first.saveFailed')}</p>}
      <SkiAreaSelector areas={{}} computedOnly euAreasUrl={euAreasUrl} placeholder={t('owner.first.add')} menuPlacement="auto" onSelect={(_c, _n, id) => { if (id) onAdd(id) }}/>
    </div>
  )
}

interface Props {
  token: string
  areasUrl?: string
  statusUrl?: string
}

/** Owner only: the European areas to build first, saved on the day server with every change. */
export default function PriorityList({token, areasUrl, statusUrl}: Props) {
  const {t} = useLang()
  const [ids, setIds] = useState<string[] | null>(null)
  const [areas, setAreas] = useState<Map<string, EuArea>>(new Map())
  const [status, setStatus] = useState<EuStatus | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const list = useRef<string[]>([])
  const busy = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    void getPriority(token).then(r => {
      if (!alive.current) return
      if (r.ok) { list.current = r.data.areas; setIds(r.data.areas) } else setLoadFailed(true)
    })
    if (areasUrl) void loadEuAreas(areasUrl).then(a => { if (alive.current) setAreas(new Map(a.map(x => [x.id, x]))) }, () => {})
    if (statusUrl) void loadEuStatus(statusUrl).then(s => { if (alive.current) setStatus(s) })
    return () => { alive.current = false }
  }, [token, areasUrl, statusUrl])

  const change = (next: (l: string[]) => string[]) => {
    if (busy.current || ids === null) return
    const prev = list.current
    const to = next(prev)
    if (to === prev) return
    busy.current = true
    list.current = to; setIds(to); setSaveFailed(false)
    void commit(prev, to, async l => (await setPriority(l, token)).ok).then(r => {
      busy.current = false
      if (!alive.current) return
      list.current = r.list; setIds(r.list); setSaveFailed(r.failed)
    })
  }
  const rows = useMemo(() => rowsFor(ids ?? [], areas, status, a => placeName(a, t)), [ids, areas, status, t])
  if (ids === null && !loadFailed) return null
  return <PriorityListView rows={rows} saveFailed={saveFailed} loadFailed={loadFailed} euAreasUrl={areasUrl}
                           onUp={i => change(l => moveUp(l, i))} onRemove={i => change(l => removeAt(l, i))} onAdd={id => change(l => addArea(l, id))}/>
}
