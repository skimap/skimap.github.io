import {useEffect, useRef, useState} from 'react'
import {embedCode, embedUrl} from '../embed/link'
import {format, type Lang, STRINGS, type StringKey, useLang} from '../i18n'
import {placeName} from '../resort/places'
import type {Resort} from '../resort/resorts'
import {Button} from '../ui/Button'
import {fieldClass} from '../ui/field'
import {Segmented} from '../ui/Segmented'
import BottomSheet from './BottomSheet'
import {useBackClose} from './useBackClose'

const HEIGHTS = ['400', '500', '600'] as const
const LANGS: {value: Lang; label: string}[] = [{value: 'hu', label: 'Magyar'}, {value: 'en', label: 'English'}]

function EmbedContent({resort}: {resort: Resort}) {
    const {lang: own, t} = useLang()
    const [lang, setLang] = useState<Lang>(own)
    const [height, setHeight] = useState<typeof HEIGHTS[number]>('500')
    const [copied, setCopied] = useState<StringKey | null>(null)
    const field = useRef<HTMLTextAreaElement>(null)
    const url = embedUrl(window.location.origin + window.location.pathname, resort, lang)
    const inLang = (k: StringKey) => STRINGS[lang][k] // for the other site's visitors
    const title = format(inLang('embed.frameTitle'), {name: placeName(resort, inLang)})
    const code = embedCode(url, title, Number(height))
    useEffect(() => setCopied(null), [code])
    const copy = () => {
        const failed = () => { field.current?.select(); setCopied('embed.copyFailed') }
        try { navigator.clipboard.writeText(code).then(() => setCopied('embed.copied'), failed) } catch { failed() } // no clipboard without https
    }
    return (
        <div className="flex flex-col gap-4 pb-3" data-testid="embed-sheet">
            <p className="m-0 text-body">{t('embed.intro')}</p>
            <div>
                <p className="m-0 mb-1 text-footnote font-semibold text-ink-2">{t('embed.language')}</p>
                <Segmented label={t('embed.language')} value={lang} onChange={setLang} options={LANGS}/>
            </div>
            <div>
                <p className="m-0 mb-1 text-footnote font-semibold text-ink-2">{t('embed.height')}</p>
                <Segmented label={t('embed.height')} value={height} onChange={setHeight} options={HEIGHTS.map(h => ({value: h, label: `${h} px`}))}/>
            </div>
            <div>
                <label htmlFor="embed-code" className="block mb-1 text-footnote font-semibold text-ink-2">{t('embed.code')}</label>
                <textarea id="embed-code" ref={field} readOnly rows={5} value={code} spellCheck={false} onFocus={e => e.currentTarget.select()}
                          className={`${fieldClass} w-full resize-none break-all`}/>
                <Button full className="mt-2" onClick={copy}>{t('embed.copy')}</Button>
                <p role="status" className="m-0 mt-1 min-h-[1.5em] text-subhead text-ink-2">{copied && t(copied)}</p>
            </div>
            <div>
                <p className="m-0 mb-1 text-footnote font-semibold text-ink-2">{t('embed.preview')}</p>
                <iframe key={url} src={url} title={title} height={height} loading="lazy" className="block w-full rounded-btn border border-solid border-separator"/>
            </div>
        </div>
    )
}

/** The code that shows a ski area's map on another site, and how it will look there. */
export default function EmbedSheet({resort, onClose}: {resort: Resort | null; onClose: () => void}) {
    const {t} = useLang()
    useBackClose(resort !== null, onClose)
    return (
        <BottomSheet open={resort !== null} onClose={onClose} title={t('embed.title')} subtitle={resort ? placeName(resort, t) : undefined} size="full">
            {resort && <EmbedContent key={resort.slug} resort={resort}/>}
        </BottomSheet>
    )
}
