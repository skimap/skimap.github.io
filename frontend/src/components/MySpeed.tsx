import {useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {setSpeedOn, type MySpeed} from '../day/pace'
import {ListGroup, ListRow} from '../ui/List'
import {SwitchRow} from '../ui/SwitchRow'

const BAND = ['speed.band0', 'speed.band1', 'speed.band2', 'speed.band3'] as const satisfies readonly StringKey[]

/** The person's four speeds and the switch. `titled`: it stands among other things. */
export function MySpeedView({speed, busy = false, failed = false, onTurn, titled = false}: {speed: MySpeed; busy?: boolean; failed?: boolean; onTurn: (on: boolean) => void; titled?: boolean}) {
  const {t} = useLang()
  const {on, kmh, days, needed, waiting} = speed
  const said = !on ? t('speed.off') : kmh ? format(t('speed.from'), {d: days}) : format(t('speed.needed'), {n: needed, d: days})
  return (
    <div data-testid="account-speed" className="flex flex-col gap-2">
      <ListGroup label={titled ? t('speed.title') : undefined}>
        <div className="px-4"><SwitchRow label={t('speed.switch')} checked={on} disabled={busy} onChange={onTurn}/></div>
        {on && kmh && kmh.map((v, i) => <ListRow key={BAND[i]} title={t(BAND[i])} value={v === null ? t('speed.few') : format(t('speed.kmh'), {n: Math.round(v)})}/>)}
      </ListGroup>
      {failed && <p role="alert" className="m-0 px-4 text-subhead text-danger">{t('speed.failed')}</p>}
      <p className="m-0 px-4 text-footnote text-ink-2">{said}{on && waiting && ` ${t('speed.waiting')}`}</p>
    </div>
  )
}

/** In Account. */
export default function MySpeedGroup({token, speed, onSpeed, titled}: {token: string; speed: MySpeed; onSpeed: (s: MySpeed) => void; titled?: boolean}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const turn = (on: boolean) => {
    setBusy(true); setFailed(false)
    void setSpeedOn(token, on).then(r => { if (r.ok) onSpeed(r.data); else setFailed(true); setBusy(false) })
  }
  return <MySpeedView speed={speed} busy={busy} failed={failed} onTurn={turn} titled={titled}/>
}
