import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {STRINGS} from '../i18n'
import type {Role, TrackRow} from './api'
import {BinListView} from './BinView'

const en = (k: keyof typeof STRINGS.en) => STRINGS.en[k]
const noop = () => {}
const row = {id: 'day-1', source: 'day', state: 'bin', resort: 'Mátra', date: '2026-12-01', label: null} as unknown as TrackRow
const row2 = {id: 'Mátra 5', source: 'archive', state: 'bin', resort: 'Mátra', date: null, label: 'a/b.gpx'} as unknown as TrackRow
function bin(p: {role: Role; tracks: TrackRow[]; confirming?: boolean; problem?: string}) {
  return renderToStaticMarkup(
    <BinListView tracks={p.tracks} role={p.role} confirming={p.confirming ?? false} busy={false} problem={p.problem ? p.problem as never : null}
      t={en} onRestore={noop} onEmpty={noop} onConfirm={noop} onCancel={noop}/>)
}

it('lets an editor restore but only the owner empty the bin', () => {
  expect(bin({role: 'editor', tracks: [row]})).toContain('Restore')
  expect(bin({role: 'editor', tracks: [row]})).not.toContain('Empty the bin')
  expect(bin({role: 'owner', tracks: [row, row2], confirming: true})).toContain('Delete 2 ski days for good?')
  expect(bin({role: 'owner', tracks: []})).toContain('The bin is empty')
})
it('names the lines and keeps the confirmation inline', () => {
  const h = bin({role: 'owner', tracks: [row, row2]})
  expect(h).toContain('Ski day'); expect(h).toContain('Mátra 5'); expect(h).toContain('Empty the bin'); expect(h).not.toContain('Delete for good')
  const c = bin({role: 'owner', tracks: [row], confirming: true})
  expect(c).toContain('Delete for good'); expect(c).toContain('Cancel')
  expect(bin({role: 'owner', tracks: [], problem: 'studio.failed'})).toContain('That did not work')
})
