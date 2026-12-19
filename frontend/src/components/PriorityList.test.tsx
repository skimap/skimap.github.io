import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider, STRINGS, type StringKey} from '../i18n'
import {PriorityListView, rowsFor, statusLine} from './PriorityList'
import type {EuArea} from '../map/euAreas'
import type {EuStatus} from '../map/euStatus'

const areas = new Map<string, EuArea>([
  ['a', {id: 'a', name: 'Alpe', lat: 1, lon: 2, country: 'AT'}],
  ['b', {id: 'b', name: 'Bormio', lat: 1, lon: 2, country: 'IT'}],
])
const status: EuStatus = {built: 'x', sun: {done: ['a'], failed: ['b']}, shade: ['a']}
const noop = () => {}
const view = (ids: string[], st: EuStatus | null, extra: {saveFailed?: boolean; loadFailed?: boolean; lang?: 'en' | 'hu'} = {}) => {
  return renderToStaticMarkup(<LangProvider><PriorityListView rows={rowsFor(ids, areas, st)} saveFailed={extra.saveFailed ?? false}
    loadFailed={extra.loadFailed ?? false} onUp={noop} onRemove={noop} onAdd={noop}/></LangProvider>)
}

describe('PriorityListView', () => {
  it('shows the rows in order with name and country, and the status words', () => {
    const h = view(['b', 'a'], status)
    expect(h.indexOf('Bormio')).toBeGreaterThan(-1)
    expect(h.indexOf('Bormio')).toBeLessThan(h.indexOf('Alpe'))
    expect(h).toContain('IT')
    expect(h).toContain('Sun: failed, tried again later · Terrain shading: waiting')
    expect(h).toContain('Sun: done · Terrain shading: done')
  })
  it('speaks Hungarian', () => {
    const hu = (k: StringKey) => STRINGS.hu[k]
    expect(statusLine({sun: 'done', shade: 'done'}, hu)).toBe('Nap: kész · Domborzatárnyék: kész')
    expect(statusLine(null, hu)).toBe(STRINGS.hu['owner.first.noStatus'])
  })
  it('says the status appears later when there is none, or the area is unknown', () => {
    expect(view(['a'], null)).toContain(STRINGS.en['owner.first.noStatus'])
    expect(view(['zzz'], status)).toContain('zzz')
    expect(view(['zzz'], status)).toContain(STRINGS.en['owner.first.noStatus'])
  })
  it('has no Move up on the first row only', () => {
    const h = view(['a', 'b'], status)
    expect(h.split(STRINGS.en['owner.first.up']).length - 1).toBe(1)
    expect(h.split(STRINGS.en['owner.first.remove']).length - 1).toBe(2)
    expect(view(['a'], status)).not.toContain(STRINGS.en['owner.first.up'])
  })
  it('shows the empty state', () => expect(view([], status)).toContain(STRINGS.en['owner.first.none']))
  it('shows the alerts only after a failure', () => {
    expect(view(['a'], status)).not.toContain('role="alert"')
    expect(view(['a'], status, {saveFailed: true})).toContain(STRINGS.en['owner.first.saveFailed'])
    expect(view(['a'], status, {loadFailed: true})).toContain(STRINGS.en['reports.loadFailed'])
  })
})
