import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import type {AdminView} from '../day/client'
import {LangProvider, STRINGS} from '../i18n'
import {reasonCounts, ReportsBody, type Loaded} from './ReportsSheet'
import type {AdminProblem} from '../day/reportState'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
afterEach(() => { vi.unstubAllGlobals() })

const VIEW: AdminView = {
  reported: [
    {kind: 'descent', target: 'abc-1', reasons: {gps_error: 2, duplicate: 1}, hidden: true, official: false},
    {kind: 'segment', target: 'seg9', reasons: {not_a_run: 1}, hidden: false, official: false},
  ],
  recent: [{id: 'abc', added: '2026-12', season: '2026-27', parts: 3}, {id: 'def', added: '2026-12', season: '2026-27', parts: 1}],
}
const render = (data: Loaded, o: {problem?: AdminProblem | null; confirmId?: string | null; lang?: string} = {}) => {
  vi.stubGlobal('navigator', {language: o.lang ?? 'en'})
  return renderToStaticMarkup(<LangProvider><ReportsBody data={data} problem={o.problem ?? null} busy={false} confirmId={o.confirmId ?? null}
    onAct={() => {}} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}}/></LangProvider>)
}

describe('ReportsBody', () => {
  it('shows the two groups with reason counts, season and parts', () => {
    const h = render({status: 'ready', view: VIEW})
    expect(h).toContain('Reported')
    expect(h).toContain('Recent uploads')
    expect(h).toContain('GPS error 2, It is already there once 1')
    expect(h).toContain('abc-1')
    expect(h).toContain('(hidden)')
    expect(h).toContain('2026-27')
    expect(h).toContain('3 descents')
    expect(h.match(/data-testid="reports-reported-row"/g)).toHaveLength(2)
    expect(h.match(/data-testid="reports-recent-row"/g)).toHaveLength(2)
  })
  it('has Restore and Mark official on every row and Delete upload on recent uploads only', () => {
    const h = render({status: 'ready', view: VIEW})
    expect(h.match(/Restore/g)).toHaveLength(4)
    expect(h.match(/Mark official/g)).toHaveLength(4)
    expect(h.match(/Delete upload/g)).toHaveLength(2)
  })
  it('asks first before deleting an upload', () => {
    const h = render({status: 'ready', view: VIEW}, {confirmId: 'abc'})
    expect(h).toContain('Delete this upload with all its descents?')
    expect(h).toContain('Yes, delete')
    expect(h.match(/Delete upload/g)).toHaveLength(1)
  })
  it('says so when there is nothing', () => {
    const h = render({status: 'ready', view: {reported: [], recent: []}})
    expect(h).toContain('No reports.')
    expect(h).toContain('No uploads yet.')
  })
  it('keeps the list and says an action failed', () => {
    const h = render({status: 'ready', view: VIEW}, {problem: 'action'})
    expect(h).toContain('That did not work. Try again.')
    expect(h).toContain('abc-1')
  })
  it('shows the sign-in hint, and a load error, in Hungarian too', () => {
    expect(render({status: 'loading'}, {problem: 'sign_in', lang: 'hu'})).toContain(STRINGS.hu['reports.signIn'])
    expect(render({status: 'error'}, {lang: 'hu'})).toContain(STRINGS.hu['reports.loadFailed'])
  })
})

describe('reasonCounts', () => {
  it('joins label and count', () => {
    expect(reasonCounts({other: 3}, k => STRINGS.en[k])).toBe('Something else 3')
  })
})
