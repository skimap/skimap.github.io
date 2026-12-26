import {useEffect, useState} from 'react'
import {format, useLang, type Lang} from '../i18n'
import {backupSummary, NIGHTS, type Night} from '../day/backup'
import {backupState, type BackupInfo, type DayResult} from '../day/client'
import {ListRow} from '../ui/List'

export type BackupView = BackupInfo | 'loading' | 'failed'

/** A day server from before the row existed answers 404: there is nothing set up on it. */
export function backupView(r: DayResult<BackupInfo>): BackupView {
  return r.ok ? r.data : r.status === 404 ? {set_up: false, copies: []} : 'failed'
}

const locale = (lang: Lang) => lang === 'hu' ? 'hu-HU' : 'en-GB'
const NIGHT: Record<Night, string> = {
  saved: 'bg-ok',
  missed: 'border-2 border-ink-3',
  late: 'border-2 border-danger',
  before: 'bg-separator',
}

function Mark({late}: {late: boolean}) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"
         aria-hidden="true" className={`shrink-0 ${late ? 'text-danger' : 'text-ok'}`}>
      <path d={late ? 'M12 3 22 20.5H2ZM12 10v4.5M12 17.4v.1' : 'm4.5 12.5 5 5L19.5 7'}/>
    </svg>
  )
}

/** When the last good copy was saved, and which of the last nights have one. */
export function BackupRowView({backup, now}: {backup: BackupView; now: Date}) {
  const {t, lang} = useLang()
  const s = typeof backup === 'object' ? backupSummary(backup.copies, now) : null
  if (!s || (typeof backup === 'object' && !backup.set_up)) {
    const value = backup === 'loading' ? '…' : t(backup === 'failed' ? 'owner.backup.failed' : backup.set_up ? 'owner.backup.none' : 'owner.backup.off')
    return <div data-testid="owner-backup"><ListRow title={t('owner.backup')} value={value}/></div>
  }
  const time = s.last.toLocaleTimeString(locale(lang), {hour: '2-digit', minute: '2-digit'})
  const value = s.daysAgo === 0 ? format(t('owner.backup.today'), {time})
    : s.daysAgo === 1 ? format(t('owner.backup.yesterday'), {time})
      : format(t('owner.backup.daysAgo'), {n: s.daysAgo})
  const full = s.last.toLocaleString(locale(lang), {month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'})
  const saved = s.nights.filter(n => n === 'saved').length
  return (
    <div data-testid="owner-backup" className="pb-3">
      <div className="min-h-[44px] flex items-center gap-3 px-4 py-2 text-body">
        <span className="flex-1 min-w-0 font-semibold text-ink">{t('owner.backup')}</span>
        <span className={`flex items-center gap-2 text-right ${s.late ? 'font-semibold text-danger' : 'text-ink-2'}`}><Mark late={s.late}/>{value}</span>
      </div>
      <div role="img" aria-label={format(t('owner.backup.nights'), {n: saved, of: NIGHTS})} className="px-4 flex gap-1">
        {s.nights.map((n, i) => <span key={i} data-night={n} className={`flex-1 h-6 rounded ${NIGHT[n]}`}/>)}
      </div>
      <div className="px-4 pt-1 flex justify-between text-footnote text-ink-2">
        <span>{s.from.toLocaleDateString(locale(lang), {month: 'short', day: 'numeric'})}</span>
        <span>{t(s.endsToday ? 'owner.backup.dayToday' : 'owner.backup.dayYesterday')}</span>
      </div>
      <p className="m-0 px-4 pt-1 text-footnote text-ink-2">
        {s.late ? format(t('owner.backup.late'), {time: full}) : format(t('owner.backup.count'), {n: s.count})}
      </p>
    </div>
  )
}

export default function BackupRow({token}: {token: string}) {
  const [backup, setBackup] = useState<BackupView>('loading')
  useEffect(() => {
    let live = true
    void backupState(token).then(r => { if (live) setBackup(backupView(r)) })
    return () => { live = false }
  }, [token])
  return <BackupRowView backup={backup} now={new Date()}/>
}
