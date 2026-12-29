// @vitest-environment jsdom
// The resort view as a whole: what the card's buttons send to the server, and which file is open afterwards.
import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import type {TrackRow} from './api'
import type {SegTodoItem} from './segTodo'

const mapProps = vi.hoisted(() => ({current: null as any}))
const api = vi.hoisted(() => ({
  studioResort: vi.fn(), studioTrack: vi.fn(), studioRemoved: vi.fn(), trackAction: vi.fn(), studioBatch: vi.fn(), studioDecisions: vi.fn(), decide: vi.fn(), undo: vi.fn(),
}))
vi.mock('./StudioMap', () => ({default: (p: unknown) => { mapProps.current = p; return null }}))
vi.mock('./api', () => api)
const published = vi.hoisted(() => ({current: {} as Record<string, object>}))
vi.mock('./data', () => ({loadPublishedStats: async () => published.current}))
vi.mock('../map/descents', async orig => ({...await orig<object>(), loadDescentStats: async () => new Map()}))
import ResortView from './ResortView'

const row = (id: string, p: Partial<TrackRow> = {}): TrackRow => ({id, source: 'archive', label: `x/${id}.gpx`, resort: 'R', skier: null, date: '2026-01-10',
  state: 'map', checked: false, official: false, edits: null, points: 40, parts: 1, hidden: false, added: null, changed: 1, bbox: [16, 47, 16.1, 47.1], warnings: [], km: 5, ...p})
const pieces = [Array.from({length: 40}, (_, i) => [47 + i * 1e-3, 16, 1000 - i, i * 10])]
const square = {type: 'Polygon' as const, coordinates: [[[16, 47], [16.01, 47], [16.01, 47.01], [16, 47]]]}
const sections = {s1: {shape: square, resort: 'R', low: true, hidden: false}, s2: {shape: square, resort: 'R', low: true, hidden: false}}
const waiting: SegTodoItem[] = ['s1', 's2'].map(seg => ({seg, decision: null, reason: 'low', resort: 'R'}))
let tracks: TrackRow[]
let log = 0

beforeEach(() => {
  vi.stubGlobal('navigator', {language: 'en'})
  log = 0
  tracks = [row('a'), row('b'), row('c')]
  const at = (id: string) => tracks.find(r => r.id === id)!
  const put = (id: string, p: Partial<TrackRow>) => { tracks = tracks.map(r => r.id === id ? {...r, ...p} : r) }
  const does: Record<string, Partial<TrackRow>> = {accept: {checked: true}, bin: {state: 'bin'}, hide: {hidden: true}, official: {official: true, checked: true, hidden: false}, unofficial: {official: false}}
  api.studioResort.mockImplementation(async () => ({ok: true, data: {tracks: tracks.filter(r => r.state !== 'bin'), reports: []}}))
  api.studioTrack.mockImplementation(async (id: string) => ({ok: true, data: {row: at(id), pieces, editable: true}}))
  api.trackAction.mockImplementation(async (id: string, action: string, extra: Partial<TrackRow>) => { put(id, does[action] ?? extra); return {ok: true, data: {...at(id), log: ++log}} })
  api.studioBatch.mockImplementation(async (_t: string, ids: string[], action: string) => {
    ids.forEach(id => put(id, does[action])); return {ok: true, data: {results: ids.map(id => ({id, ok: true, error: null})), log: ++log}} })
  api.studioDecisions.mockResolvedValue({ok: true, data: {decisions: []}})
  api.decide.mockImplementation(async () => ({ok: true, data: {log: ++log}}))
  api.undo.mockResolvedValue({ok: true})
})
afterEach(() => { published.current = {}; cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })

const onBack = vi.fn()
async function open(p: {start?: boolean; reports?: object[]} = {}) {
  if (p.reports) api.studioResort.mockImplementation(async () => ({ok: true, data: {tracks, reports: p.reports}}))
  const manifest = {version: 'v1', built: '2026-01-01T00:00:00Z', descents: 'd'} as any
  render(<LangProvider><ResortView token="t" manifest={manifest} data={{segments: sections, decisions: {}, exported: null}} decisions={[]} segItems={waiting}
    builtIso="2026-01-01T00:00:00Z" resort="R" resortNames={['R']} towns={{} as any} reports={[]} start={p.start} onDecisions={() => {}} onChanged={() => {}} onBack={onBack}/></LangProvider>)
  await screen.findAllByRole('option')
}
const pick = async (name: string) => {
  fireEvent.click(screen.getByRole('option', {name: new RegExp(name)}))
  await waitFor(() => expect(mapProps.current.edit).toBe(true))
}
const press = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', {name})) }) }
/** the title of the card at the bottom; the headings of the list are not it */
const heading = () => screen.queryAllByRole('heading', {level: 2}).find(h => !h.closest('aside'))?.textContent
const key = async (k: string) => { await act(async () => { fireEvent.keyDown(window, {key: k}) }) }

it('a click in the list opens the card; Approve goes on to the next file and can be taken back', async () => {
  await open(); expect(heading()).toBeUndefined()
  await pick('a.gpx'); expect(heading()).toBe('a.gpx'); expect(screen.getByText('1 / 3')).toBeTruthy()
  await press('Approve')
  expect(api.trackAction).toHaveBeenLastCalledWith('a', 'accept', {}, 't')
  expect(heading()).toBe('b.gpx')
  await press('Undo'); expect(api.undo).toHaveBeenLastCalledWith(1, 't')
})
it('Official switches on and off and leaves the file open, from the key too', async () => {
  await open(); await pick('a.gpx')
  await act(async () => { fireEvent.click(screen.getByRole('switch')) })
  expect(api.studioBatch).toHaveBeenLastCalledWith('t', ['a'], 'official'); expect(heading()).toBe('a.gpx')
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
  await key('o'); expect(api.studioBatch).toHaveBeenLastCalledWith('t', ['a'], 'unofficial'); expect(heading()).toBe('a.gpx')
})
it('showing a hidden archive file again is taken back in one press, newest change first', async () => {
  tracks[0] = row('a', {hidden: true, checked: false})
  await open(); await press('Done 1'); await pick('a.gpx'); await press('Show again')
  expect(api.studioBatch.mock.calls.map(c => c[2])).toEqual(['official', 'unofficial']); expect(heading()).toBe('a.gpx')
  await press('Undo'); expect(api.undo.mock.calls.map(c => c[0])).toEqual([2, 1])
})
it('a click on the open line moves the nearest end and saves it', async () => {
  await open(); await pick('a.gpx')
  await act(async () => { mapProps.current.onPoint([16, 47.005]) })
  expect(api.trackAction).toHaveBeenLastCalledWith('a', 'edits', {edits: {keep: [5, 39], cuts: []}}, 't')
  expect(screen.getByRole('status').textContent).toContain('Trimmed')
})
it('a trim that is refused puts the end back and says so', async () => {
  await open(); await pick('a.gpx')
  api.trackAction.mockResolvedValueOnce({ok: false, code: 'too_short'})
  await act(async () => { mapProps.current.onPoint([16, 47.005]) })
  expect(screen.getByRole('alert')).toBeTruthy()
  const starts = screen.getAllByRole('slider')[0]
  expect(starts.getAttribute('aria-valuenow')).toBe('0')
})
it('Escape drops a marked part first and closes the file after that', async () => {
  await open(); await pick('a.gpx')
  const lane = screen.getByTestId('lane')
  const at = (clientX: number) => ({clientX, pointerId: 1, button: 0, isPrimary: true})
  ;(lane.querySelector('[data-track]') as HTMLElement).getBoundingClientRect = () => ({left: 0, width: 400, top: 0, height: 60, right: 400, bottom: 60, x: 0, y: 0, toJSON() {}})
  fireEvent.pointerDown(lane, at(150)); fireEvent.pointerMove(lane, at(250)); fireEvent.pointerUp(lane, at(250))
  expect(screen.getByRole('button', {name: 'Cut it out'})).toBeTruthy()
  await key('Escape'); expect(screen.queryByRole('button', {name: 'Cut it out'})).toBeNull(); expect(heading()).toBe('a.gpx')
  await key('Escape'); expect(heading()).toBeUndefined()
})
it('ticked files share one card, and Approve clears the ticks', async () => {
  await open()
  const boxes = screen.getAllByRole('option').map(o => within(o).getByRole('checkbox', {hidden: true}))
  await act(async () => { fireEvent.click(boxes[0]) }); await act(async () => { fireEvent.click(boxes[1]) })
  expect(heading()).toBe('2 selected'); expect(mapProps.current.lit).toEqual(['a', 'b'])
  await press('Approve')
  expect(api.studioBatch).toHaveBeenLastCalledWith('t', ['a', 'b'], 'accept'); expect(heading()).toBeUndefined()
  expect(screen.getByRole('status').textContent).toContain('2')
})
it('the last tick taken off closes the card', async () => {
  await open()
  const box = () => within(screen.getAllByRole('option')[0]).getByRole('checkbox', {hidden: true})
  await act(async () => { fireEvent.click(box()) }); await act(async () => { fireEvent.click(box()) })
  expect(heading()).toBeUndefined()
})
it('slope sections have their own tab, and Approve goes on to the next one', async () => {
  await open(); await key('s'); expect(mapProps.current.pick).toBe(false)
  const first = screen.getAllByRole('listitem').map(li => within(li).getByRole('button'))
  expect(first).toHaveLength(2)
  await act(async () => { fireEvent.click(first[0]) })
  const current = () => screen.getAllByRole('listitem').findIndex(li => within(li).getByRole('button').getAttribute('aria-current') === 'true')
  expect(heading()).toBeTruthy(); expect(current()).toBe(0)
  await press('Approve')
  expect(api.decide).toHaveBeenLastCalledWith(expect.objectContaining({accept: true, seg: 's1'}), 't')
  expect(heading()).toBeTruthy(); expect(current()).toBe(1)
  await press('Undo'); expect(api.undo).toHaveBeenLastCalledWith(1, 't')
})
it('sections are in the order of their names, 2 before 10', async () => {
  const st = (run: string) => ({run, signed: 0, measured: 0, avg: 20, max: 30, passes: 1})
  published.current = {s1: st('10'), s2: st('2')}
  await open(); await key('s')
  await waitFor(() => expect(screen.getAllByRole('listitem').map(li => li.textContent)[0]).toMatch(/2/))
  expect(screen.getAllByRole('listitem')[1].textContent).toMatch(/10/)
})
it('Start opens the first file at once; without it the list waits', async () => {
  await open({start: true}); await waitFor(() => expect(heading()).toBe('a.gpx'))
  await key('Escape'); expect(heading()).toBeUndefined()
})
it('opens on the reported files when nothing is new, and on all when nothing waits', async () => {
  tracks = [row('a', {checked: true}), row('b', {checked: true})]
  await open({reports: [{kind: 'track', target: 'b', track: 'b', reasons: {}, hidden: false}]})
  expect(screen.getAllByRole('option')).toHaveLength(1); expect(screen.getByRole('option', {name: /b.gpx/})).toBeTruthy()
  cleanup()
  await open({reports: []}); expect(screen.getAllByRole('option')).toHaveLength(2)
})
it('Start with only a reported slope section opens that section', async () => {
  tracks = [row('a', {checked: true})]
  waiting[1] = {...waiting[1], reason: 'reported'}
  try {
    vi.stubGlobal('navigator', {language: 'en'})
    await open({start: true}).catch(() => {})
    await waitFor(() => expect(heading()).toBeTruthy()); expect(mapProps.current.pick).toBe(false)
  } finally { waiting[1] = {...waiting[1], reason: 'low'} }
})
it('the tab counts the files that wait, not all of them', async () => {
  tracks[2] = row('c', {checked: true}); await open()
  expect(screen.getByRole('radio', {name: 'Files 2'})).toBeTruthy()
})
it('approves everything with nothing wrong at once, and one Undo takes it back', async () => {
  tracks.push(row('w', {warnings: ['jump']}), row('h', {hidden: true}), row('e', {edits: {keep: [1, 30], cuts: []}}))
  await open(); await press('Approve all')
  expect(api.studioBatch.mock.calls).toEqual([['t', ['a', 'b', 'c'], 'accept']])
  expect(screen.getByRole('status').textContent).toContain('3 files approved')
  expect(screen.getAllByRole('option')).toHaveLength(2)
  await press('Undo'); expect(api.undo.mock.calls).toEqual([[1, 't']])
})
it('sends more than 500 files in several calls that are taken back together', async () => {
  tracks = Array.from({length: 1100}, (_, i) => row(`n${i}`))
  await open(); await press('Approve all')
  expect(api.studioBatch.mock.calls.map(c => c[1].length)).toEqual([500, 500, 100])
  expect(screen.getAllByRole('status').map(s => s.textContent).join()).toContain('1100 files approved')
  await press('Undo'); expect(api.undo.mock.calls.map(c => c[0])).toEqual([3, 2, 1])
})
it('when a later call fails it says so, and what went through can still be taken back', async () => {
  tracks = Array.from({length: 600}, (_, i) => row(`n${i}`))
  await open()
  const real = api.studioBatch.getMockImplementation()!
  api.studioBatch.mockImplementationOnce(real).mockResolvedValueOnce({ok: false, code: 'x'})
  await press('Approve all'); expect(screen.getByRole('alert')).toBeTruthy()
  await key('z'); expect(api.undo.mock.calls).toEqual([[1, 't']])
})
it('the last waiting file done: the list says so and leads back to the first page', async () => {
  tracks = [row('a')]; await open(); await pick('a.gpx'); await press('Approve')
  expect(heading()).toBeUndefined(); expect(screen.queryAllByRole('option')).toHaveLength(0)
  await press('Back to the to-do list'); expect(onBack).toHaveBeenCalled()
})
it('a file that is made Official stays in the list while it is open', async () => {
  await open(); await pick('a.gpx')
  await act(async () => { fireEvent.click(screen.getByRole('switch')) })
  expect(screen.getByRole('button', {name: 'To do 2'})).toBeTruthy(); expect(screen.getByText('1 / 3')).toBeTruthy()
  await key('j'); expect(heading()).toBe('b.gpx'); expect(screen.getByText('1 / 2')).toBeTruthy()
})
it('ticked files stay ticked after Official, and another chip clears the ones it hides', async () => {
  await open()
  const boxes = screen.getAllByRole('option').map(o => within(o).getByRole('checkbox'))
  await act(async () => { fireEvent.click(boxes[0]) }); await act(async () => { fireEvent.click(boxes[1]) })
  await act(async () => { fireEvent.click(screen.getByRole('switch')) })
  expect(heading()).toBe('2 selected')
  await press('To do 1'); expect(heading()).toBeUndefined()
})
it('"All" on the card ticks every file of the list', async () => {
  await open()
  await act(async () => { fireEvent.click(within(screen.getAllByRole('option')[0]).getByRole('checkbox')) })
  await press('All (3)'); expect(heading()).toBe('3 selected'); expect(screen.queryByRole('button', {name: 'All (3)'})).toBeNull()
})
it('the open file is not ticked, and a tick does not take it along', async () => {
  await open(); await pick('a.gpx')
  const box = (i: number) => within(screen.getAllByRole('option')[i]).getByRole('checkbox') as HTMLInputElement
  expect(box(0).checked).toBe(false)
  await act(async () => { fireEvent.click(box(1)) }); expect(heading()).toBe('1 selected'); expect(mapProps.current.lit).toEqual(['b'])
})
const onPhone = () => vi.stubGlobal('matchMedia', () => ({matches: false, addEventListener() {}, removeEventListener() {}}))
const resize = (i: number) => screen.getAllByRole('button', {name: 'Resize'})[i]
it('on a phone the card stays small from one file to the next', async () => {
  onPhone(); await open(); await pick('a.gpx')
  const lane = () => screen.getByTestId('lane').closest('.invisible')
  expect(lane()).toBeNull()
  const last = () => screen.getAllByRole('button', {name: 'Resize'}).length - 1
  await act(async () => { fireEvent.click(resize(last())) }); expect(lane()).toBeTruthy()
  await press('Approve'); expect(heading()).toBe('b.gpx'); expect(lane()).toBeTruthy()
})
it('on a phone the list is large while files are ticked and half after that', async () => {
  onPhone(); await open()
  const list = () => screen.getByRole('complementary').style.maxHeight
  const box = () => within(screen.getAllByRole('option')[0]).getByRole('checkbox')
  expect(list()).toBe('50%')
  await act(async () => { fireEvent.click(box()) }); expect(list()).toBe('85%')
  await act(async () => { fireEvent.click(box()) }); expect(list()).toBe('50%')
})

it('shows what the cleaning took off a ski day from file to file, and puts the tapped part back', async () => {
  tracks = [row('day-x', {source: 'day', label: null, person: {id: 'p1', name: 'Anna'}}), row('day-y', {source: 'day', label: null, person: {id: 'p2', name: 'Bea'}})]
  const part = (from: number) => ({span: [from, from + 50], why: 'slow', m: 640, drop: 95, points: [[47, 16, 1500], [47.001, 16, 1405]]})
  api.studioRemoved.mockResolvedValue({ok: true, data: {removed: [part(10), part(100)], private: false}})
  await open(); await pick('Anna')
  expect(api.studioRemoved).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(screen.getByRole('switch', {name: 'Removed parts'})) })
  expect(api.studioRemoved).toHaveBeenLastCalledWith('day-x', 't')
  expect(mapProps.current.removed.features).toHaveLength(2)
  expect(mapProps.current.edit).toBe(false) // a tap that misses must not move the trim
  await act(async () => { mapProps.current.onRemoved(1) })
  expect(mapProps.current.removed.features[1].properties.chosen).toBe(true)
  await press('Put back')
  expect(api.trackAction).toHaveBeenLastCalledWith('day-x', 'put_back', {span: [100, 150]}, 't')
  await press(/^Undo/); expect(api.undo).toHaveBeenLastCalledWith(1, 't')
  await act(async () => { fireEvent.click(screen.getByRole('option', {name: /Bea/})) })
  expect(api.studioRemoved).toHaveBeenLastCalledWith('day-y', 't')
  api.studioRemoved.mockResolvedValue({ok: false, status: 404})
  await act(async () => { fireEvent.click(screen.getByRole('option', {name: /Anna/})) })
  expect(screen.getByRole('alert').textContent).toContain('could not be loaded')
})
