import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {STRINGS} from '../i18n'
import type {LogEntry} from './api'
import {ChangesListView, describeEntry, undoProblem, whoLabel} from './ChangesView'

const en = (k: keyof typeof STRINGS.en) => STRINGS.en[k]
const noop = () => {}
const e = (over: Partial<LogEntry>): LogEntry => ({id: 1, at: Date.parse('2026-12-19T09:05:00') / 1000, role: 'editor', who: 'abc123',
  action: 'bin', kind: 'track', target: 'Mátra 5', undone: false, undoable: true, ...over})
function list(p: {entries: LogEntry[]; now: Date; more?: boolean; problem?: string; busyId?: number | null}) {
  return renderToStaticMarkup(
    <ChangesListView entries={p.entries} more={p.more ?? false} busyId={p.busyId ?? null} problem={p.problem ? p.problem as never : null}
      now={p.now} t={en} onUndo={noop} onMore={noop}/>)
}

it('describes lines and offers Undo only where it can', () => {
  const h = list({entries: [e({}), e({id: 2, action: 'undo', undoable: false}), e({id: 3, undone: true})], now: new Date('2026-12-19T12:00:00')})
  expect(h).toContain('Moved to bin · Mátra 5'); expect(h).toContain('Editor · …abc123'); expect(h).toContain('09:05')
  expect(h.match(/data-testid="undo-/g)).toHaveLength(1); expect(h).toContain('Undone')
})
it('names a visitor ski day and explains a refused undo', () => {
  expect(describeEntry(e({target: 'day-u1'}), en)).toBe('Moved to bin · Ski day')
  expect(en(undoProblem('changed_since'))).toBe('It changed again since then: undo the newer change first.')
  expect(undoProblem('nope')).toBe('studio.failed'); expect(undoProblem(undefined)).toBe('studio.failed')
})
it('shows the date for an older line, and a Show older button only when there is more', () => {
  const old = e({at: Date.parse('2026-12-01T18:30:00') / 1000})
  const h = list({entries: [old], now: new Date('2026-12-19T12:00:00'), more: true})
  expect(h).toContain('2026-12-01 18:30'); expect(h).toContain('Show older changes')
  expect(list({entries: [old], now: new Date('2026-12-19T12:00:00')})).not.toContain('Show older changes')
})
it('handles slope sections, account rows, unknown actions and visitors', () => {
  expect(describeEntry(e({action: 'decide', kind: 'segment', target: 's1'}), en)).toBe('Slope section decision · Slope section')
  expect(describeEntry(e({action: 'link', kind: 'passkey', target: 'x'}), en)).toBe('Sign-in method added')
  expect(describeEntry(e({action: 'merge', kind: 'account', target: 'x'}), en)).toBe('Accounts joined')
  expect(describeEntry(e({action: 'priority', kind: 'build', target: ''}), en)).toBe('Map update order changed')
  expect(describeEntry(e({action: 'empty_bin', kind: 'bin', target: ''}), en)).toBe('Bin emptied')
  expect(describeEntry(e({action: 'weird', kind: 'track', target: 'A'}), en)).toBe('weird · A')
  expect(whoLabel(e({role: 'visitor'}), en)).toBe('Visitor · …abc123')
})
it('shows a problem line', () => {
  expect(list({entries: [], now: new Date(), problem: 'studio.err.gone'})).toContain('It no longer exists.')
})

it('names putting the map back, with no Undo', () => {
  const h = list({entries: [e({action: 'undo_map', kind: 'build', target: '20261222-0217-beef123', undoable: false})], now: new Date()})
  expect(h).toContain('>Put the previous map back<'); expect(h).not.toContain('data-testid="undo-')
})
it('names who made a change and whose ski day it was', () => {
  expect(whoLabel(e({name: 'Éva'}), en)).toBe('Editor · Éva')
  expect(whoLabel(e({name: null}), en)).toBe('Editor · …abc123')
  expect(describeEntry(e({target: 'day-u1', person: {id: '4f2a1c', name: 'Anna'}}), en)).toBe('Moved to bin · Anna')
  expect(describeEntry(e({kind: 'descent', target: 'u1-0', person: {id: '4f2a1c', name: null}}), en)).toBe('Moved to bin · Skier 4f2a1c')
})
