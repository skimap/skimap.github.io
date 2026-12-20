import {expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {ToolRail, toolOf} from './ToolRail'

const render = (tool: 'select' | 'trim' | 'cut' | 'section') => renderToStaticMarkup(<LangProvider><ToolRail tool={tool} onTool={() => {}}/></LangProvider>)
const buttons = (h: string) => h.match(/<button[^>]*>.*?<\/button>/g) ?? []

it('has the four tools with their keys, in order', () => {
  const b = buttons(render('select'))
  expect(b).toHaveLength(4)
  expect(b.map(x => x.replace(/<[^>]+>/g, ''))).toEqual(['VSelect', 'TTrim', 'XCut', 'SSection'])
})
it('marks only the active tool, in blue', () => {
  const b = buttons(render('cut'))
  expect(b.filter(x => x.includes('aria-pressed="true"'))).toHaveLength(1)
  expect(b[2]).toContain('aria-pressed="true"'); expect(b[2]).toContain('#1d73d8')
  expect(b[0]).toContain('aria-pressed="false"')
})
it('turns a tool action into its tool', () => {
  expect(toolOf('tool:trim')).toBe('trim'); expect(toolOf('approve')).toBeNull()
})

import {ToolOptions} from './ToolRail'
import {draftFor} from './trackTools'
const options = (tool: 'select' | 'trim' | 'cut' | 'section', p: Record<string, unknown> = {}) => renderToStaticMarkup(
  <LangProvider><ToolOptions tool={tool} editable draft={draftFor(null, 10)} hasEdits={false} busy={false} notice={null} problem={null}
    onSaveTrim={() => {}} onCut={() => {}} onClearEdits={() => {}} onCancel={() => {}} {...p}/></LangProvider>)
it('the Cut strip offers "Cut out this stretch" and a red Cancel', () => {
  const h = options('cut', {draft: {...draftFor(null, 10), cutFrom: 2, cutTo: 5}})
  expect(h).toContain('Cut out this stretch'); expect(h).toMatch(/text-danger[^>]*>Cancel</)
  expect(options('cut')).toMatch(/disabled(="")?[^>]*[^>]*>Cut out this stretch/)
})
it('the other strips show their hint and no cut buttons', () => {
  expect(options('select')).toContain('Pick a file'); expect(options('select')).not.toContain('Cancel')
  expect(options('section')).toContain('slope section'); expect(options('trim')).toContain('Save the trim')
  expect(options('cut', {editable: false})).toContain('not available'); expect(options('cut', {editable: false})).not.toContain('Cancel')
})
it('shows the latest result or problem at the right', () => {
  expect(options('select', {notice: '3 approved, 1 skipped'})).toContain('3 approved, 1 skipped')
  const h = options('select', {notice: 'x', problem: 'It changed again'})
  expect(h).toContain('role="alert"'); expect(h).not.toContain('>x<')
})
it('a notice with an undo shows an Undo button that calls it', () => {
  const h = options('select', {notice: '3 approved, 1 skipped', onUndo: () => {}})
  expect(h).toContain('3 approved, 1 skipped'); expect(h).toMatch(/<button[^>]*>Undo<\/button>/)
  expect(options('select', {notice: 'x'})).not.toContain('Undo')
})
