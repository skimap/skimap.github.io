import {expect, it} from 'vitest'
import {keyAction, type Action} from './shortcuts'

const press = (key: string, extra: Record<string, unknown> = {}) => keyAction({key, target: {tagName: 'DIV'}, ...extra})

it('maps every key as in the design', () => {
  const map: Record<string, Action> = {
    v: 'tool:select', t: 'tool:trim', x: 'tool:cut', s: 'tool:section',
    a: 'approve', b: 'bin', h: 'hide', o: 'official', z: 'undo', j: 'next', k: 'prev', Escape: 'clear',
  }
  for (const [key, action] of Object.entries(map)) expect(press(key)).toBe(action)
})
it('takes a capital letter (Shift held) like the small one', () => {
  expect(press('A', {shiftKey: true})).toBe('approve')
})
it('ignores other keys', () => {
  expect(press('q')).toBeNull(); expect(press('Enter')).toBeNull()
})
it('ignores keys typed into text fields, selects and editable areas', () => {
  for (const target of [{tagName: 'INPUT', type: 'text'}, {tagName: 'INPUT', type: 'search'}, {tagName: 'TEXTAREA'}, {tagName: 'SELECT'},
    {tagName: 'DIV', isContentEditable: true}]) expect(keyAction({key: 'a', target})).toBeNull()
})
it('still works on a checkbox or a button', () => {
  expect(keyAction({key: 'a', target: {tagName: 'INPUT', type: 'checkbox'}})).toBe('approve')
  expect(keyAction({key: 'b', target: {tagName: 'BUTTON'}})).toBe('bin')
})
it('ignores a key held with Ctrl, Cmd or Alt', () => {
  expect(press('a', {ctrlKey: true})).toBeNull(); expect(press('z', {metaKey: true})).toBeNull(); expect(press('s', {altKey: true})).toBeNull()
})
