import type {Lang} from '../i18n'

/** A number with a decimal comma in Hungarian and a point in English. */
export const decimal = (n: number, digits: number, lang: Lang): string => {
    const s = n.toFixed(digits)
    return lang === 'hu' ? s.replace('.', ',') : s
}
