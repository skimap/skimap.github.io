// The small card over the map where several tracks lie under a click: one entry per track, the one chosen marked.
import {format, useLang} from '../i18n'
import {formatDate} from '../map/descents'
import {baseName, timeOf, type Row} from './listModel'

interface Props {
  rows: Row[]
  /** the id chosen now */
  current: string | null
  onChoose: (id: string) => void
  onHover: (id: string | null) => void
}

export function PickCard({rows, current, onChoose, onHover}: Props) {
  const {t, lang} = useLang()
  return (
    <div role="dialog" aria-label={format(t('studio.pick.title'), {n: rows.length})}
      className="absolute left-3 top-3 z-10 flex max-h-[60%] w-[240px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-card border border-separator bg-surface shadow-lg">
      <p className="m-0 shrink-0 border-b border-separator px-3 py-2 text-subhead font-semibold text-ink">
        {format(t('studio.pick.title'), {n: rows.length})}
      </p>
      <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0" onMouseLeave={() => onHover(null)}>
        {rows.map(r => {
          const name = r.source === 'archive' ? baseName(r.label ?? r.id) : r.skier ?? t('studio.skiDay')
          const when = [formatDate(r.date, lang), timeOf(r)].filter(Boolean).join(' ')
          return (
            <li key={r.id}>
              <button type="button" onClick={() => onChoose(r.id)} onMouseEnter={() => onHover(r.id)} onFocus={() => onHover(r.id)} onBlur={() => onHover(null)}
                aria-current={r.id === current ? 'true' : undefined}
                className={`flex min-h-[36px] w-full flex-col items-start border-0 px-3 py-1 text-left text-footnote text-ink ${r.id === current ? 'bg-accent-soft font-semibold' : 'bg-transparent'}`}>
                <span className="w-full truncate">{name}</span>
                {when && <span className="text-ink-2">{when}</span>}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
