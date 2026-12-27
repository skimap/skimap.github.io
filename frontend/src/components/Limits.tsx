import {useEffect, useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {limits, type LimitRow, type Limits} from '../day/client'
import {ListGroup, ListRow} from '../ui/List'

const LABEL: Partial<Record<string, StringKey>> = {days: 'limits.days', shortcut: 'limits.shortcut', reports: 'limits.reports', names: 'limits.names'}
const NEAR = 0.8 // of a limit: from here on the bar is orange

/** How full a bar is, in percent, and its colour: orange when the limit is near, red when it is reached. */
export function fill(used: number, max: number): {percent: number; state: 'fine' | 'near' | 'full'} {
  const share = max > 0 ? Math.min(used / max, 1) : 1
  return {percent: share * 100, state: share >= 1 ? 'full' : share >= NEAR ? 'near' : 'fine'}
}

const COLOUR = {fine: 'bg-accent', near: 'bg-near', full: 'bg-danger'} as const

function Bar({title, used, max}: {title: string; used: number; max: number}) {
  const {t} = useLang()
  const {percent, state} = fill(used, max)
  const said = format(t('limits.of'), {n: used, max})
  return (
    <div className="flex flex-col gap-2 px-4 pt-2 pb-3">
      <div className="flex items-baseline gap-3 text-body">
        <span className="flex-1 min-w-0 break-words font-semibold text-ink">{title}</span>
        <span className={`shrink-0 ${state === 'full' ? 'font-semibold text-danger' : 'text-ink-2'}`}>{said}</span>
      </div>
      <div role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(used, max)} aria-valuetext={said}
           className="relative h-2 overflow-hidden rounded-full">
        <div className="absolute inset-0 bg-ink-3 opacity-25"/>
        <div data-state={state} className={`relative h-full rounded-full ${COLOUR[state]}`} style={{width: `${percent}%`, minWidth: used > 0 ? 8 : 0}}/>
      </div>
    </div>
  )
}

function Rows({rows}: {rows: LimitRow[]}) {
  const {t} = useLang()
  return <>{rows.map(({what, used, max}) => {
    const label = LABEL[what]
    if (!label) return null
    return max === null ? <ListRow key={what} title={t(label)} value={t('limits.none')}/> : <Bar key={what} title={t(label)} used={used} max={max}/>
  })}</>
}

/** Today's limits: the person's own, then those shared by everybody on the same connection. */
export function LimitsView({limits: {resets, account, network}}: {limits: Limits}) {
  const {t, lang} = useLang()
  const time = new Date(resets * 1000).toLocaleTimeString(lang === 'hu' ? 'hu-HU' : 'en-GB', {hour: '2-digit', minute: '2-digit'})
  const staff = account.some(r => r.what === 'shortcut')
  return (
    <div data-testid="account-limits" className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <ListGroup label={t('limits.title')} aside={format(t('limits.resets'), {time})}><Rows rows={account}/></ListGroup>
        <p className="m-0 px-4 text-footnote text-ink-2">{t(staff ? 'limits.hintStaff' : 'limits.hint')}</p>
      </div>
      <div className="flex flex-col gap-2">
        <ListGroup label={t('limits.network')}><Rows rows={network}/></ListGroup>
        <p className="m-0 px-4 text-footnote text-ink-2">{t('limits.networkHint')}</p>
      </div>
    </div>
  )
}

/** In Account; nothing while it loads, or with a server from before this. */
export default function LimitsGroup({token}: {token: string}) {
  const [now, setNow] = useState<Limits | null>(null)
  useEffect(() => {
    let live = true
    setNow(null)
    void limits(token).then(r => { if (live && r.ok && Array.isArray(r.data?.account)) setNow(r.data) })
    return () => { live = false }
  }, [token])
  return now && <LimitsView limits={now}/>
}
