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
