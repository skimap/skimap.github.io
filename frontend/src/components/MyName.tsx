import {useEffect, useState} from 'react'
import {useLang} from '../i18n'
import {saveMyName} from '../day/client'
import {notePersonName, usePersonName} from '../day/person'
import {cleanName} from '../live/client'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'
import {MAX_NAME} from './GroupSheet'

/** "Your name" in Account. Nothing until the account has loaded, or with a server from before this. `untitled`: the page says it already. */
export default function MyName({token, untitled = false}: {token: string; untitled?: boolean}) {
  const {t} = useLang()
  const saved = usePersonName(token)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<'account.nameSaved' | 'account.nameCleared' | 'live.badName' | 'shortcut.failed' | null>(null)
  useEffect(() => { setText(saved ?? '') }, [saved])
  if (saved === undefined) return null
  const name = cleanName(text)
  const save = async () => {
    setBusy(true); setSaid(null)
    const r = await saveMyName(name, token)
    setBusy(false)
    if (r.ok) {
      setText(r.data.name ?? '')
      notePersonName(token, r.data.name)
      setSaid(r.data.name ? 'account.nameSaved' : 'account.nameCleared')
    } else setSaid(r.status === 400 ? 'live.badName' : 'shortcut.failed')
  }
  const failed = said === 'live.badName' || said === 'shortcut.failed'
  return (
    <form data-testid="account-name" className="flex flex-col gap-2" onSubmit={e => { e.preventDefault(); if (!busy && name !== (saved ?? '')) void save() }}>
      <label htmlFor="account-name-field" className={untitled ? 'sr-only' : 'px-4 text-footnote font-semibold uppercase text-ink-2'}>{t('live.name')}</label>
      <div className="flex gap-2">
        <input id="account-name-field" type="text" maxLength={MAX_NAME} value={text} autoComplete="nickname" aria-describedby="account-name-hint"
               onChange={e => { setText(e.target.value); setSaid(null) }} className={`${fieldClass} min-w-0 flex-1`}/>
        <Button type="submit" variant="secondary" disabled={busy || name === (saved ?? '')}>{t('account.nameSave')}</Button>
      </div>
      {said && <p role={failed ? 'alert' : 'status'} className={`m-0 px-4 text-subhead ${failed ? 'text-danger' : 'font-semibold text-ink'}`}>{t(said)}</p>}
      <p id="account-name-hint" className="m-0 px-4 text-footnote text-ink-2">{t('account.nameHint')}</p>
    </form>
  )
}
