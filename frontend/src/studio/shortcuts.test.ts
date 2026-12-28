import {expect, it} from 'vitest'
import {handleKey, keyAction, type Action} from './shortcuts'

const press = (key: string, extra: Record<string, unknown> = {}) => keyAction({key, target: {tagName: 'DIV'}, ...extra})

it('maps every key as in the design', () => {
  const map: Record<string, Action> = {
    v: 'tool:select', t: 'tool:trim', x: 'tool:cut', s: 'tool:section',
    a: 'approve', b: 'bin', h: 'hide', o: 'official', u: 'unofficial', z: 'undo', j: 'next', k: 'prev', Escape: 'clear', n: 'nextJump', Delete: 'cutRange', Backspace: 'cutRange',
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

const fake = (key: string, p: Record<string, unknown> = {}) => ({key, target: {tagName: 'DIV'}, preventDefault() { this.prevented = true }, prevented: false, ...p})
it('the window handler runs the action and takes the key', () => {
  const ran: Action[] = []; const e = fake('b')
  handleKey(e, a => ran.push(a))
  expect(ran).toEqual(['bin']); expect(e.prevented).toBe(true)
})
it('the window handler leaves typed, repeated, handled and unmapped keys alone', () => {
  const ran: Action[] = []
  for (const e of [fake('b', {target: {tagName: 'INPUT', type: 'search'}}), fake('b', {repeat: true}), fake('b', {defaultPrevented: true}), fake('q'), fake('b', {ctrlKey: true})]) {
    handleKey(e, a => ran.push(a)); expect(e.prevented).toBe(false)
  }
  expect(ran).toEqual([])
})
