// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'

const mapProps = vi.hoisted(() => ({current: null as any}))
vi.mock('./HomeMap', () => ({default: (p: unknown) => { mapProps.current = p; return null }}))
import {HomeView, type HomeViewProps} from './HomeView'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const at = (wide: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({matches: wide, media: q, addEventListener() {}, removeEventListener() {}}))
const rows = [{resort: 'A', new: 2, reports: 1, unsorted: 0, segments: 0}, {resort: 'B', new: 0, reports: 0, unsorted: 0, segments: 5}, {resort: null, new: 1, reports: 0, unsorted: 0, segments: 0}]
function home(p: Partial<HomeViewProps> = {}) {
  vi.stubGlobal('navigator', {language: 'en'})
  const f = {onView: vi.fn(), onSignOut: vi.fn()}
  render(<LangProvider><HomeView manifest={{} as any} role="owner" view="list" rows={rows} places={new Map([['A', [14, 47]], ['B', [13, 46]]])} {...f} {...p}><p>inside</p></HomeView></LangProvider>)
  return f
}
it.each([true, false])('leads to the history and the bin (laptop: %s)', wide => {
  at(wide)
  const f = home(), role = wide ? 'radio' : 'button'
  fireEvent.click(screen.getByRole(role, {name: 'History'})); expect(f.onView).toHaveBeenLastCalledWith('changes')
  fireEvent.click(screen.getByRole(role, {name: 'Bin'})); expect(f.onView).toHaveBeenLastCalledWith('bin')
  expect(screen.getByText('inside')).toBeTruthy(); expect(screen.getByText('Owner')).toBeTruthy()
})
it('signs out from the menu, which Escape closes', () => {
  at(true)
  const f = home(), menu = () => screen.getByRole('button', {name: 'Account'})
  expect(screen.queryByRole('button', {name: 'Sign out'})).toBeNull()
  fireEvent.click(menu()); fireEvent.keyDown(screen.getByRole('button', {name: 'Sign out'}), {key: 'Escape'})
  expect(screen.queryByRole('button', {name: 'Sign out'})).toBeNull(); expect(f.onSignOut).not.toHaveBeenCalled()
  fireEvent.click(menu()); fireEvent.click(screen.getByRole('button', {name: 'Sign out'})); expect(f.onSignOut).toHaveBeenCalledTimes(1)
})
it('puts the resorts on the map with what waits there; one without a place is left out', () => {
  at(true); home()
  expect(mapProps.current.dots).toEqual([{resort: 'A', at: [14, 47], waiting: 3}, {resort: 'B', at: [13, 46], waiting: 0}])
})
