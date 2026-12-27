import {useEffect, useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {refreshPace, setSpeedOn, type MySpeed} from '../day/pace'
import {ListGroup, ListRow} from '../ui/List'
import {SwitchRow} from '../ui/SwitchRow'

const BAND = ['speed.band0', 'speed.band1', 'speed.band2', 'speed.band3'] as const satisfies readonly StringKey[]

/** The person's four speeds and the switch. */
export function MySpeedView({speed, busy = false, failed = false, onTurn}: {speed: MySpeed; busy?: boolean; failed?: boolean; onTurn: (on: boolean) => void}) {
  const {t} = useLang()
  const {on, kmh, days, needed, waiting} = speed
  const said = !on ? t('speed.off') : kmh ? format(t('speed.from'), {d: days}) : format(t('speed.needed'), {n: needed, d: days})
  return (
    <div data-testid="account-speed" className="flex flex-col gap-2">
      <ListGroup label={t('speed.title')}>
        <div className="px-4"><SwitchRow label={t('speed.switch')} checked={on} disabled={busy} onChange={onTurn}/></div>
        {on && kmh && kmh.map((v, i) => <ListRow key={BAND[i]} title={t(BAND[i])} value={v === null ? t('speed.few') : format(t('speed.kmh'), {n: Math.round(v)})}/>)}
      </ListGroup>
      {failed && <p role="alert" className="m-0 px-4 text-subhead text-danger">{t('speed.failed')}</p>}
      <p className="m-0 px-4 text-footnote text-ink-2">{said}{on && waiting && ` ${t('speed.waiting')}`}</p>
    </div>
  )
}

/** In Account; nothing while it loads, or with a server from before this. */
export default function MySpeedGroup({token}: {token: string}) {
  const [speed, setSpeed] = useState<MySpeed | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    setSpeed(null)
    void refreshPace(token, true).then(r => { if (live && r?.ok) setSpeed(r.data) })
    return () => { live = false }
  }, [token])
  if (!speed) return null
  const turn = (on: boolean) => {
    setBusy(true); setFailed(false)
    void setSpeedOn(token, on).then(r => { if (r.ok) setSpeed(r.data); else setFailed(true); setBusy(false) })
  }
  return <MySpeedView speed={speed} busy={busy} failed={failed} onTurn={turn}/>
}
