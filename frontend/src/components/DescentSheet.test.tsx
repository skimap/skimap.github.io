import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {DescentBody} from './DescentSheet'
import type {DescentStats} from '../map/descents'

const STATS = {avg: 21.4, max: 38, len: 1234, drop: 210, date: '2026-01-15'} as unknown as DescentStats
const html = () => renderToStaticMarkup(<LangProvider><DescentBody stats={STATS}/></LangProvider>)

describe('DescentBody', () => {
    it('shows tabular numbers on the shared tile, not a hand-sized 28 px', () => {
        const h = html()
        expect(h).toContain('tabular-nums')
        expect(h).not.toContain('text-[28px]')
        expect(h).toContain('bg-surface-2')
    })
    it('keeps the four numbers', () => {
        const h = html()
        expect(h).toContain('21%')
        expect(h).toContain('38%')
        expect(h).toContain('210 m')
    })
})

describe('DescentBody Report button', () => {
    const wrap = (stats: DescentStats, onReport?: (t: string) => void) =>
        renderToStaticMarkup(<LangProvider><DescentBody stats={stats} onReport={onReport}/></LangProvider>)
    const day = {...STATS, file: 'day-abc-1.gpx'} as DescentStats
    const archive = {...STATS, file: 'kaprun-2024.gpx'} as DescentStats
    it('reports the whole track of a visitor day', () => {
        let got = ''
        expect(wrap(day, t => { got = t })).toContain('>Report this ski day<')
        void got
    })
    it('is a plain button below everything else', () => {
        const h = wrap(day, () => {})
        expect(h).toMatch(/<button[^>]*bg-transparent[^>]*>Report this ski day<\/button>$/)
    })
    it('reports archive tracks too', () => {
        expect(wrap(archive, () => {})).toContain('>Report this ski day<')
    })
    it('is absent when the day server is off (no handler)', () => {
        expect(wrap(day)).not.toContain('>Report this ski day<')
    })
})
