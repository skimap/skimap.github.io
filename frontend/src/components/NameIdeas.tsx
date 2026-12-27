import {useState} from 'react'
import type {LatLon} from '../route/graph'
import {type AreaName, type NameDecision, type NameIdea, NAME_MAX, NAME_MIN} from '../day/client'
import {format, useLang} from '../i18n'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'
import {ListGroup} from '../ui/List'

interface Props {
  /** What waits for the owner, and what they approved; undefined with an older day server. */
  names?: NameIdea[]
  named?: AreaName[]
  busy: boolean
  onDecide: (d: NameDecision) => void
  onShowPlace?: (at: LatLon, label: string) => void
}

/** One suggested name: the owner can correct it before it is approved. */
function IdeaRow({idea, busy, onDecide, onShowPlace}: {idea: NameIdea} & Pick<Props, 'busy' | 'onDecide' | 'onShowPlace'>) {
  const {t} = useLang()
  const [name, setName] = useState(idea.name)
  const text = name.trim()
  return (
    <div data-testid="name-idea" className="px-4 py-2 flex flex-col gap-2">
      <label className="flex flex-col gap-1">
        <span className="text-subhead text-ink-2 break-words">{format(t('names.near'), {place: idea.near})}</span>
        <input type="text" maxLength={NAME_MAX} value={name} onChange={e => setName(e.target.value)} className={fieldClass}/>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button small disabled={busy || text.length < NAME_MIN} onClick={() => onDecide({action: 'approve', id: idea.id, name: text})}>{t('names.approve')}</Button>
        <Button variant="destructive" small disabled={busy} onClick={() => onDecide({action: 'reject', id: idea.id})}>{t('names.reject')}</Button>
        {onShowPlace && <Button variant="secondary" small onClick={() => onShowPlace([idea.lat, idea.lon], text)}>{t('day.show')}</Button>}
      </div>
    </div>
  )
}

/** The owner's lists of suggested and approved names for ski areas that have none. */
export default function NameIdeas({names, named = [], busy, onDecide, onShowPlace}: Props) {
  const {t} = useLang()
  if (!names) return null
  return <>
    <ListGroup label={t('names.title')}>
      {names.length === 0
        ? <p className="m-0 px-4 py-3 text-subhead text-ink-2">{t('names.none')}</p>
        : names.map(i => <IdeaRow key={i.id} idea={i} busy={busy} onDecide={onDecide} onShowPlace={onShowPlace}/>)}
    </ListGroup>
    {named.length > 0 && <div>
      <ListGroup label={t('names.approved')}>
        {named.map(n => (
          <div key={n.area} data-testid="name-approved" className="px-4 py-2 min-h-[44px] flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="m-0 text-body font-semibold break-words">{n.name}</p>
              <p className="m-0 text-subhead text-ink-2 break-words">{format(t('names.near'), {place: n.near})}</p>
            </div>
            <Button variant="secondary" small className="!bg-surface" disabled={busy} onClick={() => onDecide({action: 'take_back', area: n.area})}>{t('names.takeBack')}</Button>
          </div>
        ))}
      </ListGroup>
      <p className="m-0 mt-1 px-4 text-footnote text-ink-2">{t('names.nextMap')}</p>
    </div>}
  </>
}
