import {useEffect, useState} from 'react'
import {format, useLang} from '../i18n'
import {uploadRoom, type UploadRoom} from '../day/client'

/** The owner is warned from this part of the server's limit (DAY_MAX_UPLOADS) on. */
const WARN_FROM = 0.8
export const roomIsLow = ({count, max}: UploadRoom) => count >= max * WARN_FROM

/** The warning that the most days the server keeps is near, or reached. Nothing while there is room. */
export function UploadLimitView({count, max}: UploadRoom) {
  const {t, lang} = useLang()
  if (!roomIsLow({count, max})) return null
  const num = (n: number) => n.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-GB')
  return (
    <div role="alert" data-testid="owner-upload-limit" className="px-4 py-3">
      <p className="m-0 text-body font-semibold text-danger">{format(t('owner.uploads.used'), {n: num(count), max: num(max)})}</p>
      <p className="m-0 pt-1 text-footnote text-ink-2">
        {count >= max ? t('owner.uploads.full') : format(t('owner.uploads.near'), {max: num(max)})} {t('owner.uploads.raise')}
      </p>
    </div>
  )
}

/** Asks once when Account opens. An older day server, or none in reach, shows nothing. */
export default function UploadLimit({token}: {token: string}) {
  const [room, setRoom] = useState<UploadRoom | null>(null)
  useEffect(() => {
    let live = true
    void uploadRoom(token).then(r => { if (live) setRoom(r.ok ? r.data : null) })
    return () => { live = false }
  }, [token])
  return room && <UploadLimitView {...room}/>
}
