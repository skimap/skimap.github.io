import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import type {BatchItem} from '../day/batch'
import type {BatchSnapshot} from '../day/batchRun'
import {STRINGS, LangProvider} from '../i18n'
import {readProjectFile} from '../testSupport'
import BatchList from './BatchList'
import {DayFooter} from './DaySheet'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
afterEach(() => { vi.unstubAllGlobals() })

const wrap = (el: React.ReactElement, lang = 'en') => {
  vi.stubGlobal('navigator', {language: lang})
  return renderToStaticMarkup(<LangProvider>{el}</LangProvider>)
}
const summary = {resort: 'Kaprun', descents: 3, totalDrop: 900, longest: 500, steepestAvg: 30}
const item = (name: string, status: BatchItem['status'], extra: Partial<BatchItem> = {}): BatchItem =>
  ({key: name, name, file: null, status, code: null, summary: null, parts: null, tries: 0, ...extra})
const snap = (items: BatchItem[], extra: Partial<BatchSnapshot> = {}): BatchSnapshot =>
  ({items, cut: false, checking: false, running: false, stop: null, asked: false, ...extra})
const noop = () => {}
const list = (s: BatchSnapshot, lang = 'en') => wrap(<BatchList snapshot={s} onRetry={noop} onDay={noop}/>, lang)

describe('BatchList', () => {
  it('ready and sending rows: date and resort as the title, run count, status text', () => {
    const h = list(snap([item('a.gpx', 'ready', {summary, date: '2026-02-01'}), item('b.gpx', 'sending', {summary: {...summary, resort: null, descents: 1}, date: '2026-02-02'})], {running: true}))
    expect(h).toContain('1 February 2026 · Kaprun')
    expect(h).toContain('2 February 2026<')
    expect(h).toContain('3 runs')
    expect(h).toContain('1 run<')
    expect(h).toContain('Ready')
    expect(h).toContain('Adding…')
  })
  it('a ready row has its date to correct; what is being sent or done has not', () => {
    const items = [item('a.gpx', 'ready', {summary, date: '2026-02-01', day: '2025-02-01'}), item('b.gpx', 'ready', {summary, date: '2026-02-02'}), item('c.gpx', 'added', {summary, date: '2026-02-03'})]
    const h = list(snap(items))
    expect(h).toContain('1 February 2025 · Kaprun')
    expect(h.match(/type="date"/g)?.length).toBe(2)
    expect(h).toContain('The file says 1 February 2026.')
    expect(h.match(/Read from the times in the file/g)?.length).toBe(1)
    expect(list(snap(items, {running: true}))).not.toContain('type="date"')
  })
  it('an added row whose corrected date was not taken says so', () => {
    expect(list(snap([item('a.gpx', 'added', {summary, date: '2026-02-01', day: '2025-02-01', dateLost: true})]))).toContain('The date you set was not saved')
  })
  it('without a timestamp the title falls back to the file name', () => {
    expect(list(snap([item('a.gpx', 'ready', {summary, date: null})]))).toContain('a.gpx · Kaprun')
  })
  it('added, duplicate and limit rows', () => {
    const h = list(snap([item('a.gpx', 'added', {summary}), item('b.gpx', 'duplicate', {summary}), item('c.gpx', 'limit', {summary})]))
    expect(h).toContain('Added')
    expect(h).toContain('Already added')
    expect(h).toContain('Daily limit reached, try tomorrow')
  })
  it('a left-out row shows the file name and the day.reject reason', () => {
    const h = list(snap([item('junk.gpx', 'left_out', {code: 'not_gpx'})]))
    expect(h).toContain('junk.gpx')
    expect(h).toContain('>Left out<')
    expect(h).toContain(STRINGS.en['day.reject.not_gpx'].replace(/'/g, '&#x27;'))
  })
  it('a failed row says Failed and has Try again', () => {
    const h = list(snap([item('a.gpx', 'failed', {summary, file: new File(['x'], 'a.gpx')})]))
    expect(h).toContain('Failed')
    expect(h).toContain('Try again')
    expect(list(snap([item('a.gpx', 'added', {summary})]))).not.toContain('Try again')
  })
  it('the cut line only when the pick was cut', () => {
    expect(list(snap([item('a.gpx', 'added')], {cut: true}))).toContain('Only the first 100 files are taken')
    expect(list(snap([item('a.gpx', 'added')]))).not.toContain('Only the first 100')
  })
  it('the summary line at the end, not while running', () => {
    const items = [item('a.gpx', 'added'), item('b.gpx', 'added'), item('c.gpx', 'duplicate'), item('d.gpx', 'left_out', {code: 'no_skiing'})]
    expect(list(snap(items))).toContain('2 added, 1 already there, 1 left out')
    expect(list(snap(items, {running: true}))).not.toContain('already there,')
  })
  it('says it is reading the files while checking', () => {
    expect(list(snap([], {checking: true, running: true}))).toContain('Checking your ski day')
  })
  it('speaks Hungarian', () => {
    const h = list(snap([item('a.gpx', 'added', {summary, date: '2026-02-01'}), item('c.gpx', 'duplicate')]), 'hu')
    expect(h).toContain('3 lesiklás')
    expect(h).toContain('Hozzáadva')
    expect(h).toContain('1 hozzáadva, 1 már megvolt, 0 kihagyva')
  })
})

describe('BatchList, reasons and stops', () => {
  it('a final failure shows its reason and no Try again; a plain failure keeps Try again', () => {
    const final = list(snap([item('a.gpx', 'failed', {code: 'too_large', final: true})]))
    expect(final).toContain('Failed')
    expect(final).toContain('This file is over 5 MB. Export a single ski day.')
    expect(final).not.toContain('Try again')
    expect(list(snap([item('a.gpx', 'failed', {file: new File(['x'], 'a.gpx')})]))).toContain('Try again')
  })
  it('after a full map the unsent rows say so', () => {
    const h = list(snap([item('a.gpx', 'limit', {code: 'full'})], {stop: 'full'}))
    expect(h).toContain(STRINGS.en['day.reject.full'])
    expect(h).not.toContain('Daily limit reached')
  })
  it('a stop for no connection says nothing is lost', () => {
    expect(list(snap([item('a.gpx', 'ready')], {stop: 'offline'}))).toContain('Stopped: no connection')
  })
})

describe('DayFooter with a batch', () => {
  const foot = (s: BatchSnapshot, offline = false) =>
    wrap(<DayFooter view={{kind: 'pick'}} batch={s} offline={offline} onAdd={noop} onChoose={noop} onMore={noop} onSignIn={noop}/>)
  it('Add N days while ready and idle', () => {
    expect(foot(snap([item('a', 'ready'), item('b', 'ready'), item('c', 'added')]))).toContain('Add 2 ski days')
  })
  it('Add waits until every ready day has a possible date, and says so', () => {
    const h = foot(snap([item('a', 'ready', {date: '2026-02-01', day: ''}), item('b', 'ready', {date: '2026-02-02'})]))
    expect(h).toContain('Choose a day between 2000 and today.')
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*>Add 2 ski days/)
    expect(foot(snap([item('a', 'added', {date: '2026-02-01', day: ''}), item('b', 'ready', {date: '2026-02-02'})]))).not.toContain('disabled=""')
  })
  it('Adding n of N, disabled, while sending', () => {
    const h = foot(snap([item('a', 'added'), item('b', 'sending'), item('c', 'ready'), item('d', 'left_out')], {running: true}))
    expect(h).toContain('Adding 2 of 3')
    expect(h).toContain('disabled=""')
  })
  it('Sign in to go on when stopped on sign-in', () => {
    expect(foot(snap([item('a', 'ready')], {stop: 'sign_in'}))).toContain('Sign in to go on')
  })
  it('Add N days after an offline stop, never only Add more with files unsent', () => {
    const h = foot(snap([item('a', 'added'), item('b', 'ready'), item('c', 'ready')], {stop: 'offline'}))
    expect(h).toContain('Add 2 ski days')
    expect(h).not.toContain('Add more')
  })
  it('Add more when done', () => {
    expect(foot(snap([item('a', 'added')]))).toContain('Add more')
  })
  it('no batch: the footer is as before', () => {
    expect(wrap(<DayFooter view={{kind: 'pick'}} offline={false} onAdd={noop} onChoose={noop}/>)).toBe('')
  })
})

describe('the sheet wiring', () => {
  const sheet = readProjectFile('src/components/DaySheet.tsx')
  it('the picker takes many files; the size is checked before a file is read', () => {
    expect(sheet).toContain('multiple')
    const read = readProjectFile('src/day/batch.ts')
    expect(read.indexOf("code: 'too_large'")).toBeGreaterThan(-1)
    expect(read.indexOf("code: 'too_large'")).toBeLessThan(read.indexOf('arrayBuffer()'))
  })
  it('a many-file pick discards an open preview before the batch starts', () => {
    const multi = sheet.slice(sheet.indexOf('files.length > 1'), sheet.indexOf('batchRun.start('))
    expect(multi).toContain('setView(PICK)')
    expect(multi).toContain('life.current.invalidate()')
  })
  it('the refresh, the sign-out stop and the unload guard are wired', () => {
    expect(sheet).toContain('refreshAfter(')
    expect(sheet).toContain('shouldAutoResume(')
    expect(readProjectFile('src/day/batchRun.ts')).toContain("'beforeunload'")
  })
})
