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
    expect(h).toContain('GPS error × 2, Duplicate of another track × 1')
    expect(h).toContain('abc-1')
    expect(h).toContain('(hidden)')
    expect(h).toContain('2026-27')
    expect(h).toContain('3 descents')
    expect(h).toContain('2026-27 · 1 descent<')
    expect(h).not.toContain('1 descents')
    expect(h.match(/data-testid="reports-reported-row"/g)).toHaveLength(2)
    expect(h.match(/data-testid="reports-recent-row"/g)).toHaveLength(2)
  })
  it('offers Restore, Mark official and Delete upload on reported descents, and only Done on segments', () => {
    const h = render({status: 'ready', view: VIEW})
    const rows = h.split('data-testid="reports-reported-row"').slice(1)
    expect(rows).toHaveLength(2)
    const [descent, segment] = rows.map(r => r.split('data-testid="reports-recent-row"')[0])
    for (const label of ['Restore', 'Mark official', 'Delete upload']) expect(descent).toContain(label)
    expect(descent).not.toContain('>Done<')
    expect(segment).toContain('>Done<')
    for (const label of ['Restore', 'Mark official', 'Delete upload']) expect(segment).not.toContain(label)
    const recent = h.slice(h.indexOf('Recent uploads'))
    expect(recent.match(/Restore/g)).toHaveLength(2)
    expect(recent.match(/Mark official/g)).toHaveLength(2)
    expect(recent.match(/Delete upload/g)).toHaveLength(2)
  })
  it('asks first before deleting an upload', () => {
    const h = render({status: 'ready', view: VIEW}, {confirmId: 'abc'})
    expect(h).toContain('Delete this upload with all its descents?')
    expect(h).toContain('Yes, delete')
    expect(h.match(/Delete upload/g)).toHaveLength(2) // the reported descent and the other recent row
  })
  it('asks first before deleting the upload of a reported descent, and keeps the segment row plain', () => {
    const h = render({status: 'ready', view: VIEW}, {confirmId: 'r:abc-1'})
    expect(h).toContain('Delete this upload with all its descents?')
    expect(h.match(/Yes, delete/g)).toHaveLength(1)
    expect(h.match(/Delete upload/g)).toHaveLength(2) // the two recent rows; the reported one is confirming
    expect(h).toContain('>Done<')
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
    expect(reasonCounts({other: 3}, k => STRINGS.en[k])).toBe('Other × 3')
  })
  it('uses the spec labels, short and the same in the sheet and the list', () => {
    expect(STRINGS.en['report.reason.not_skiing']).toBe('Not skiing (car, lift, walking)')
    expect(STRINGS.en['report.reason.duplicate']).toBe('Duplicate of another track')
    expect(STRINGS.hu['report.reason.not_skiing']).toBe('Nem síelés (autó, lift, gyaloglás)')
    expect(STRINGS.hu['report.reason.duplicate']).toBe('Egy másik nyomvonal másolata')
    expect([STRINGS.en['report.reason.wrong_steepness'], STRINGS.en['report.reason.not_a_run'], STRINGS.en['report.reason.wrong_place']])
      .toEqual(['Wrong steepness', 'Not a ski run', 'Wrong place'])
  })
})

describe('owner: show an upload on the map', () => {
  it('offers Show on map on reported descents and recent uploads, not on segments', () => {
    vi.stubGlobal('navigator', {language: 'en'})
    const h = renderToStaticMarkup(<LangProvider><ReportsBody data={{status: 'ready', view: VIEW}} problem={null} busy={false} confirmId={null}
      onAct={() => {}} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}} showingId="abc" onShow={() => {}}/></LangProvider>)
    const reported = h.split('data-testid="reports-reported-row"').slice(1).map(r => r.split('data-testid="reports-recent-row"')[0])
    expect(reported[0]).toContain('Show on map')
    expect(reported[1]).not.toContain('Show on map')
    const recent = h.split('data-testid="reports-recent-row"').slice(1)
    expect(recent[0]).toContain('Stop showing')
    expect(recent[0]).not.toContain('Hide from map')
    expect(recent[1]).toContain('Show on map')
  })
})

describe('owner: reported tracks', () => {
  const view = (items: AdminView['reported']): Loaded => ({status: 'ready', view: {reported: items, recent: []}})
  const row = (item: AdminView['reported'][number], confirmId: string | null = null) => {
    vi.stubGlobal('navigator', {language: 'en'})
    return renderToStaticMarkup(<LangProvider><ReportsBody data={view([item])} problem={null} busy={false} confirmId={confirmId}
      onAct={() => {}} onTrack={() => {}} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}} onShow={() => {}}/></LangProvider>)
  }
  it('offers Restore, Mark official, Keep as is, Show on map and Delete upload on a hidden visitor track', () => {
    const h = row({kind: 'track', target: 'day-abc', reasons: {gps_error: 1}, hidden: true, official: false, archive: false})
    expect(h).toContain('Ski day day-abc')
    for (const label of ['Restore', 'Mark official', 'Keep as is', 'Show on map', 'Delete upload']) expect(h).toContain(label)
    expect(h).not.toContain('>Hide<')
  })
  it('offers Hide and Keep as is on an archive track, nothing that needs an upload', () => {
    const h = row({kind: 'track', target: 'Mátra 5', reasons: {wrong_place: 1}, hidden: false, official: true, archive: true})
    expect(h).toContain('Archive ski day Mátra 5')
    expect(h).toContain('>Hide<')
    expect(h).toContain('Keep as is')
    for (const label of ['Restore', 'Mark official', 'Show on map', 'Delete upload']) expect(h).not.toContain(label)
  })
  it('offers Restore once an archive track is hidden', () => {
    const h = row({kind: 'track', target: 'Mátra 5', reasons: {wrong_place: 1}, hidden: true, official: true, archive: true})
    expect(h).toContain('Restore')
    expect(h).not.toContain('>Hide<')
  })
})
it('names a reported ski day by its skier', () => {
  const base = {reasons: {gps_error: 1}, hidden: true, official: false}
  const h = render({status: 'ready', view: {recent: [], reported: [
    {kind: 'track', target: 'day-abc', person: {id: '4f2a1c', name: 'Anna'}, ...base}, {kind: 'descent', target: 'abc-1', person: {id: '4f2a1c', name: null}, ...base}]}})
  expect(h).toContain('>Anna (hidden)<')
  expect(h).toContain('Recorded run · Skier 4f2a1c (hidden)')
  expect(h).not.toContain('day-abc<')
})
