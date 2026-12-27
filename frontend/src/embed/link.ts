// The embed page's address (/embed/?terep=<name>&lang=<hu|en>) and the code that other sites paste.
import type {Lang} from '../i18n'
import {parseResortLink, type Resort} from '../resort/resorts'

export interface EmbedAsk {
    /** The area's address; null when none is asked for. */
    slug: string | null;
    /** Absent: the visitor's own language. */
    lang?: Lang;
}

export function readEmbed(search: string): EmbedAsk {
    const lang = new URLSearchParams(search).get('lang')
    return {slug: parseResortLink(search), ...(lang === 'hu' || lang === 'en' ? {lang} : {})}
}

/** `base`: the site's address, with the slash at its end. */
export const embedUrl = (base: string, r: Pick<Resort, 'slug' | 'short'>, lang: Lang): string => `${base}embed/?terep=${r.short ?? r.slug}&lang=${lang}`

const HTML: Record<string, string> = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}
const escape = (s: string) => s.replace(/[&<>"]/g, c => HTML[c])

/** One line without a script, so that site builders which strip scripts keep it. */
export const embedCode = (url: string, title: string, height: number): string =>
    `<iframe src="${escape(url)}" title="${escape(title)}" width="100%" height="${height}" style="border:0" loading="lazy"></iframe>`
