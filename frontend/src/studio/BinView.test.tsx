import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {STRINGS} from '../i18n'
import type {Role, TrackRow} from './api'
import {BinListView} from './BinView'

const en = (k: keyof typeof STRINGS.en) => STRINGS.en[k]
const noop = () => {}
const row = {id: 'day-1', source: 'day', state: 'bin', resort: 'Mátra', date: '2026-12-01', label: null} as unknown as TrackRow
const row2 = {id: 'Mátra 5', source: 'archive', state: 'bin', resort: 'Mátra', date: null, label: 'a/b.gpx'} as unknown as TrackRow
function bin(p: {role: Role; tracks: TrackRow[]; confirming?: boolean; problem?: string; lang?: 'en' | 'hu'}) {
  return renderToStaticMarkup(
    <BinListView tracks={p.tracks} role={p.role} confirming={p.confirming ?? false} busy={false} problem={p.problem ? p.problem as never : null}
      t={en} lang={p.lang ?? 'en'} onRestore={noop} onEmpty={noop} onConfirm={noop} onCancel={noop}/>)
}

it('lets an editor restore but only the owner empty the bin', () => {
  expect(bin({role: 'editor', tracks: [row]})).toContain('Restore')
  expect(bin({role: 'editor', tracks: [row]})).not.toContain('Empty the bin')
  expect(bin({role: 'owner', tracks: [row, row2], confirming: true})).toContain('Delete everything in the bin for good?')
  expect(bin({role: 'owner', tracks: []})).toContain('The bin is empty')
})
it('names the lines and keeps the confirmation inline', () => {
  const h = bin({role: 'owner', tracks: [row, row2]})
  expect(h).toContain('Ski day'); expect(h).toContain('Mátra 5'); expect(h).toContain('Empty the bin'); expect(h).not.toContain('Delete for good')
  const c = bin({role: 'owner', tracks: [row], confirming: true})
  expect(c).toContain('Delete for good'); expect(c).toContain('Cancel')
  expect(bin({role: 'owner', tracks: [], problem: 'studio.failed'})).toContain('That did not work')
})

it('tells binned ski days apart by the day they went into the bin', () => {
  const a = {...row, id: 'day-a', date: null, changed: Date.UTC(2026, 11, 3, 10) / 1000} as unknown as TrackRow
  const b = {...row, id: 'day-b', date: null, changed: Date.UTC(2026, 11, 5, 10) / 1000} as unknown as TrackRow
  const h = bin({role: 'owner', tracks: [a, b]})
  expect(h).toContain('3 December 2026'); expect(h).toContain('5 December 2026')
  expect(h).toContain('In the bin since 3 December 2026')
  expect(bin({role: 'owner', tracks: [a], lang: 'hu'})).toContain('In the bin since 2026. december 3.')  // the date follows lang, the words follow t
  expect(STRINGS.hu['studio.bin.since']).toBe('Lomtárban {date} óta')
  expect(bin({role: 'owner', tracks: [{...row2, changed: Date.UTC(2026, 11, 3) / 1000} as unknown as TrackRow]})).not.toContain('December')
})
it('words the empty confirmation for anything in the bin and keeps the count', () => {
  const h = bin({role: 'owner', tracks: [row, row2], confirming: true})
  expect(h).toContain('2'); expect(h).not.toContain('ski days')
  expect(STRINGS.hu['studio.emptyConfirm']).toContain('lomtár teljes tartalmát')
})
it('names a binned ski day by its skier', () => {
  expect(bin({role: 'owner', tracks: [{...row, person: {id: '4f2a1c', name: 'Anna'}}]})).toContain('Anna · 2026-12-01 · Mátra')
})
