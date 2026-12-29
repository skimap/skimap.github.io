import {useEffect, useState} from 'react'
import {useLang} from '../i18n'
import {dayPushState, disablePush, enablePush, type DayPushState} from '../day/push'
import {Button} from '../ui/Button'
import {ListGroup} from '../ui/List'
import {SwitchRow} from '../ui/SwitchRow'

/** "Tell me when my day is on the map" for this device, as the offer and the account switch see it. */
export interface Tell {
  status: DayPushState
  /** stillOn: it could not be turned off. */
  problem: 'denied' | 'failed' | 'stillOn' | null
  busy: boolean
  /** It was turned on just now, here. */
  turned: boolean
  turn: (on: boolean) => void
}

function useTellDays(token: string): Tell {
  const [status, setStatus] = useState<DayPushState>('hidden')
  const [problem, setProblem] = useState<Tell['problem']>(null)
  const [busy, setBusy] = useState(false)
  const [turned, setTurned] = useState(false)
  useEffect(() => {
    let live = true
    void dayPushState(token, navigator as never, window).then(s => { if (live) setStatus(s) })
    return () => { live = false }
  }, [token])
  const turn = (want: boolean) => {
    setBusy(true); setProblem(null)
    void (async () => {
      if (want) {
        const r = await enablePush(token, 'day')
        if (r === 'on') { setStatus('on'); setTurned(true) }
        else setProblem(r)
      } else if (await disablePush(token, 'day')) {
        setStatus('off'); setTurned(false)
      } else setProblem('stillOn')
      setBusy(false)
    })()
  }
  return {status, problem, busy, turned, turn}
}

const PROBLEM = {denied: 'day.tellDenied', failed: 'day.tellFailed', stillOn: 'push.offFailed'} as const

/** Under a day that was just added. */
export function TellOfferView({tell}: {tell: Tell}) {
  const {t} = useLang()
  if (tell.turned) return <p role="status" className="m-0 text-subhead text-ink-2">{t('day.tellOn')}</p>
  if (tell.status === 'install') return <p className="m-0 text-subhead text-ink-2">{t('day.tellInstall')}</p>
  if (tell.status !== 'off') return null
  return (
    <>
      <Button variant="secondary" full disabled={tell.busy} data-testid="day-tell" onClick={() => tell.turn(true)}>{t('day.tell')}</Button>
      {tell.problem && <p role="alert" className="m-0 text-subhead text-ink-2">{t(PROBLEM[tell.problem])}</p>}
    </>
  )
}

export function TellSwitchView({tell}: {tell: Tell}) {
  const {t} = useLang()
  if (tell.status === 'hidden') return null
  const detail = tell.status === 'install' ? t('day.tellInstall') : tell.problem ? t(PROBLEM[tell.problem]) : undefined
  return (
    <div data-testid="account-tell-days" className="px-4">
      <SwitchRow label={t('account.tellDays')} checked={tell.status === 'on'} onChange={tell.turn} detail={detail}
                 disabled={tell.busy || tell.status === 'install'}/>
    </div>
  )
}

export function TellOffer({token}: {token: string}) {
  return <TellOfferView tell={useTellDays(token)}/>
}

/** `alone`: in a group of its own, which is not there when the switch is not. */
export function TellSwitch({token, alone = false}: {token: string; alone?: boolean}) {
  const tell = useTellDays(token)
  if (tell.status === 'hidden') return null
  return alone ? <ListGroup><TellSwitchView tell={tell}/></ListGroup> : <TellSwitchView tell={tell}/>
}
