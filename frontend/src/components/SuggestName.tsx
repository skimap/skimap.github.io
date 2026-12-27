import {type FormEvent, useEffect, useRef, useState} from 'react'
import {setToken} from '../day/auth'
import {NAME_MAX, NAME_MIN, suggestName, type NamelessPlace} from '../day/client'
import {createGuard, createLife} from '../day/dayState'
import {afterSuggest, type SuggestProblem} from '../day/suggestState'
import {type StringKey, useLang} from '../i18n'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'

const PROBLEM: Record<SuggestProblem, StringKey> = {
  already_named: 'suggest.err.already_named', limit: 'suggest.err.limit', full: 'suggest.err.full', bad_name: 'suggest.err.bad_name',
  sign_in: 'suggest.err.sign_in', offline: 'suggest.err.offline', failed: 'suggest.err.failed',
}

/** What was typed, and for which place: signing in opens over the card, and the text must still be there after it. */
let draft: {area: string; name: string} | null = null

/** On the card of a ski area without a name: a button that opens one text field. The owner checks what is sent. */
export default function SuggestName({place, token, onNeedSignIn}: {place: NamelessPlace; token: string | null; onNeedSignIn: () => void}) {
  const {t} = useLang()
  const kept = draft?.area === place.area ? draft.name : null
  const [open, setOpen] = useState(kept !== null)
  const [name, setName] = useState(kept ?? '')
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)
  const [problem, setProblem] = useState<SuggestProblem | null>(null)
  const life = useRef(createLife())
  const guard = useRef(createGuard())
  useEffect(() => { const l = life.current; l.mount(); return () => l.unmount() }, [])

  const form = useRef<HTMLFormElement>(null)
  // Half of it can lie under the sheet's footer: the button to send comes into sight with the field.
  useEffect(() => { if (open) form.current?.scrollIntoView?.({block: 'nearest'}) }, [open])
  const thanks = useRef<HTMLParagraphElement>(null)
  // The thanks is much shorter than the form it replaces: on a small phone it would stay above what is in sight.
  useEffect(() => { if (done) thanks.current?.scrollIntoView?.({block: 'nearest'}) }, [done])

  const type = (v: string) => { draft = {area: place.area, name: v}; setName(v); setProblem(null) }
  const cancel = () => { draft = null; setName(''); setProblem(null); setOpen(false) }
  const text = name.trim()
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (text.length < NAME_MIN) return
    if (!token) { onNeedSignIn(); return }
    void guard.current.run(async () => {
      setSending(true); setProblem(null)
      const o = afterSuggest(await suggestName(place, text, token))
      if (o.done) draft = null
      if (o.clearToken) setToken(null)
      if (!life.current.alive()) return
      setSending(false); setDone(o.done); setProblem(o.problem)
      if (o.problem === 'sign_in') onNeedSignIn()
    })
  }

  if (done) return <p ref={thanks} role="status" data-testid="suggest-done" className="m-0 text-subhead font-semibold">{t('suggest.done')}</p>
  if (!open) return <Button variant="secondary" full data-testid="suggest-open" onClick={() => setOpen(true)}>{t('suggest.open')}</Button>
  return (
    <form ref={form} data-testid="suggest-form" onSubmit={send} className="bg-surface-2 rounded-tile p-4 flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-callout font-semibold">{t('suggest.label')}</span>
        <input type="text" autoFocus={kept === null} maxLength={NAME_MAX} enterKeyHint="send" autoComplete="off" value={name} onChange={e => type(e.target.value)} className={fieldClass}/>
      </label>
      {problem && <p role="alert" data-testid="suggest-problem" className="m-0 text-subhead font-semibold text-danger">{t(PROBLEM[problem])}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="flex-1" disabled={sending || text.length < NAME_MIN}>{t(sending ? 'report.sending' : 'suggest.send')}</Button>
        <Button variant="plain" disabled={sending} onClick={cancel}>{t('suggest.cancel')}</Button>
      </div>
      <p className="m-0 text-subhead text-ink-2">{t(token ? 'suggest.hint' : 'suggest.hintSignIn')}</p>
    </form>
  )
}
