// "Approve clean files": says how many files qualify, names the first 20, and asks once. At most 500 go in one batch
// (the server's limit), so a bigger set is approved in rounds, each one Undo-able on its own.
import {format, useLang} from '../i18n'
import type {Row} from './listModel'

export const CLEAN_MAX = 500
export const CLEAN_NAMES = 20

const nameOf = (r: Row) => r.label ? r.label.slice(r.label.lastIndexOf('/') + 1) : r.skier ?? r.id

/** What the dialog offers: every qualifying file counted, the ids that go in this batch, the names it shows. */
export function cleanPlan(rows: Row[]): {total: number; ids: string[]; names: string[]} {
  return {total: rows.length, ids: rows.slice(0, CLEAN_MAX).map(r => r.id), names: rows.slice(0, CLEAN_NAMES).map(nameOf)}
}

interface Props {
  /** the clean files */
  rows: Row[]
  busy: boolean
  onConfirm: (ids: string[]) => void
  onCancel: () => void
}

export function CleanDialog({rows, busy, onConfirm, onCancel}: Props) {
  const {t} = useLang()
  const plan = cleanPlan(rows)
  const going = plan.ids.length
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="clean-title"
        className="flex max-h-full w-full max-w-md flex-col gap-3 overflow-hidden rounded-sheet bg-surface p-4 shadow-xl">
        <h2 id="clean-title" className="m-0 text-headline font-semibold text-ink">{t('studio.clean.title')}</h2>
        {plan.total === 0
          ? <p className="m-0 text-body text-ink-2">{t('studio.clean.none')}</p>
          : (
            <>
              <p className="m-0 text-body text-ink">{format(t('studio.clean.count'), {n: plan.total})}</p>
              <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0 text-subhead text-ink-2">
                {plan.names.map((n, i) => <li key={i} className="truncate">{n}</li>)}
                {plan.total > plan.names.length && <li>{format(t('studio.clean.more'), {n: plan.total - plan.names.length})}</li>}
              </ul>
              {plan.total > going && <p className="m-0 text-subhead text-ink-2">{format(t('studio.clean.capped'), {max: CLEAN_MAX})}</p>}
            </>
          )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel}
            className="min-h-[44px] rounded-btn border-0 bg-surface-2 px-4 text-subhead font-semibold text-ink">{t('studio.cancel')}</button>
          {plan.total > 0 && (
            <button type="button" disabled={busy} onClick={() => onConfirm(plan.ids)}
              className="min-h-[44px] rounded-btn border-0 bg-ok px-4 text-subhead font-semibold text-white disabled:opacity-40">
              {going === 1 ? t('studio.clean.confirm.one') : format(t('studio.clean.confirm'), {n: going})}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
