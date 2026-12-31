import type {ReactNode} from 'react'
import {format, type StringKey} from '../i18n'
import {showsShortcut} from '../day/shortcut'
import {CalendarIcon, FlagIcon, LimitsIcon, MapIcon, OpenOutIcon, PasskeyIcon, ShareIcon, SpeedIcon} from '../ui/icons'
import {Flake} from '../ui/snowIcons'
import type {RowTone} from '../ui/List'
import {limitState, siteState, type AccountStatus} from './accountStatus'

export type SectionId = 'days' | 'speed' | 'shortcut' | 'limits' | 'signIn' | 'reports' | 'site' | 'snow' | 'studio'

/** One thing in Account: a row on the phone's first page, a tab in the laptop's window. */
export interface AccountSection {
  id: SectionId
  /** site: for those who run it. */
  group: 'own' | 'site'
  icon: ReactNode
  title: string
  value?: string
  tone?: RowTone
  /** The value says nothing that has to be seen; the laptop's narrow column leaves it out. */
  minor?: boolean
  /** Opens in a new tab. */
  href?: string
}

interface Input {
  status: AccountStatus
  owner: boolean
  editor: boolean
  reportCount: number
  /** Automatic map updates wait. */
  paused: boolean
  ios: boolean
  /** The shortcut's page; '' when there is none. */
  shortcut: string
  now: Date
}

/** What this person has in Account. A part that their server does not know is left out. */
export function accountSections({status, owner, editor, reportCount, paused, ios, shortcut, now}: Input, t: (k: StringKey) => string): AccountSection[] {
  const {days, speed, key, limits, snow} = status
  const out: AccountSection[] = [{id: 'days', group: 'own', icon: <CalendarIcon/>, title: t('day.mine'), value: days.state === 'ready' ? String(days.data) : undefined}]
  const onOff = (on: boolean) => ({value: t(on ? 'account.on' : 'account.off'), minor: true})
  if (speed.state !== 'absent') out.push({id: 'speed', group: 'own', icon: <SpeedIcon/>, title: t('speed.title'), ...(speed.state === 'ready' ? onOff(speed.data.on) : {})})
  if (key.state !== 'absent' && showsShortcut({ios, owner, url: shortcut, key: key.state === 'ready' ? key.data : null}))
    out.push({id: 'shortcut', group: 'own', icon: <ShareIcon/>, title: t('shortcut.title'), ...(key.state === 'ready' ? onOff(key.data !== null) : {})})
  if (limits.state !== 'absent') {
    const full = limits.state === 'ready' ? limitState(limits.data) : 'fine'
    out.push({id: 'limits', group: 'own', icon: <LimitsIcon/>, title: t('limits.title'),
      ...(full === 'full' ? {value: t('limits.full'), tone: 'bad'} : full === 'near' ? {value: t('limits.near'), tone: 'near'} : {})})
  }
  out.push({id: 'signIn', group: 'own', icon: <PasskeyIcon/>, title: t('account.signInPage')})
  if (owner) {
    const site = siteState({...status, paused, now})
    out.push({id: 'reports', group: 'site', icon: <FlagIcon/>, title: t('account.reports'), value: String(reportCount)},
      {id: 'site', group: 'site', icon: <MapIcon/>, title: t('account.site'),
        ...(site === null ? {} : site === 'fine' ? {value: t('account.siteFine'), minor: true} : site === 'paused' ? {value: t('account.sitePaused'), tone: 'near'}
          : {value: site.problems === 1 ? t('account.siteProblem') : format(t('account.siteProblems'), {n: site.problems}), tone: 'bad'})})
  }
  if (owner && snow.state !== 'absent') {
    const right = snow.state === 'ready' ? snow.data.right : null
    out.push({id: 'snow', group: 'site', icon: <Flake k={1} size={22}/>, title: t('snowModel.title'), ...(right?.of ? {value: `${Math.round(right.yes / right.of * 100)}%`, minor: true} : {})})
  }
  if (owner || editor) out.push({id: 'studio', group: 'site', icon: <OpenOutIcon/>, title: t('account.studio'), href: '/studio/'})
  return out
}
