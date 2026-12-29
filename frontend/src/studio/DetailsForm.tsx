// The details of the open file: the resort, and for an archive file the skier and the date too. A name that is not in the
// list is asked about before it starts a resort of its own.
import {Fragment, useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'
import type {TrackRow} from './api'
import {byTown, type ResortTowns} from './resortTowns'
import {metaFields} from './trackTools'

export type MetaBody = {resort?: string | null; skier?: string | null; date?: string | null; /** The resort name is not in the list and is meant so. */ new?: true}

interface Props {
  row: TrackRow
  /** the resort names the form suggests */
  resorts: string[]
  /** the towns near them: a town typed as the resort offers the resorts there */
  towns?: ResortTowns
  busy: boolean
  onMeta: (body: MetaBody) => void
  onCancel: () => void
}

const META_TEXT = {resort: 'studio.resort', skier: 'studio.skier', date: 'studio.date'} as const satisfies Record<'resort' | 'skier' | 'date', StringKey>
const MIN_TOWN = 3 // letters typed before towns are looked for
const MAX_NEAR = 5

export function DetailsForm({row, resorts, towns, busy, onMeta, onCancel}: Props) {
  const {t} = useLang()
  const fields = metaFields(row)
  const [values, setValues] = useState<Record<string, string>>(
    () => ({resort: row.resort ?? '', skier: row.skier ?? '', date: row.date ?? ''}))
  // A misspelt name would start a ski area of its own, so a name that is not in the list is asked about first.
  const [asking, setAsking] = useState(false)
  const name = values.resort.trim()
  const unknown = name !== '' && name !== (row.resort ?? '') && !resorts.includes(name)
  const near = unknown && towns && name.length >= MIN_TOWN ? byTown(resorts, towns, name).slice(0, MAX_NEAR) : []
  const submit = (sure: boolean) => {
    if (unknown && !sure) { setAsking(true); return }
    setAsking(false)
    onMeta({...Object.fromEntries(fields.map(f => [f, values[f].trim() === '' ? null : values[f].trim()])), ...(unknown ? {new: true as const} : {})})
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); submit(false) }}>
      <div className="flex flex-wrap gap-3">
      {fields.map(f => (
        <Fragment key={f}>
          <label className={`flex min-w-0 flex-col gap-1 text-footnote text-ink-2 ${f === 'resort' ? 'basis-full md:basis-[220px]' : 'basis-[140px]'} flex-1`}>
            {t(META_TEXT[f])}
            <input className={fieldClass} type={f === 'date' ? 'date' : 'text'} value={values[f]}
              list={f === 'resort' ? 'studio-resorts' : undefined}
              onChange={e => { setAsking(false); setValues(v => ({...v, [f]: e.target.value})) }}/>
          </label>
          {f === 'resort' && near.length > 0 && (
            <div role="group" aria-label={t('studio.nearTown')} className="flex basis-full flex-col gap-1">
              <p className="m-0 text-footnote text-ink-2">{t('studio.nearTown')}</p>
              <div className="flex flex-wrap gap-2">
                {near.map(n => (
                  <Button key={n.resort} variant="secondary" small disabled={busy} onClick={() => { setAsking(false); setValues(v => ({...v, resort: n.resort})) }}>
                    {n.resort} · {n.town}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Fragment>
      ))}
      </div>
      <datalist id="studio-resorts">{resorts.map(r => <option key={r} value={r}/>)}</datalist>
      {asking ? (
        <div role="alert" className="flex flex-col gap-2">
          <p className="m-0 text-subhead text-ink">{format(t('studio.newResort'), {name})}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" small disabled={busy} onClick={() => submit(true)}>{t('studio.newResortYes')}</Button>
            <Button variant="plain" small onClick={() => setAsking(false)}>{t('studio.cancel')}</Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button type="submit" small disabled={busy}>{t('studio.saveDetails')}</Button>
          <Button variant="plain" small onClick={onCancel}>{t('studio.cancel')}</Button>
        </div>
      )}
    </form>
  )
}
