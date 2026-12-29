import {expect, it} from 'vitest'
import {STRINGS, type StringKey} from '../i18n'
import {notePersonName, personLabel, personNameOf} from './person'

const hu = (k: StringKey) => STRINGS.hu[k]
it('calls a skier by name, else by the end of the account id', () => {
  expect(personLabel({id: '4f2a1c', name: 'Anna'}, hu)).toBe('Anna')
  expect(personLabel({id: '4f2a1c', name: null}, hu)).toBe('Síelő 4f2a1c')
  expect(personLabel(null, hu)).toBeNull()
  expect(personLabel(undefined, hu)).toBeNull()
})
it('knows the name of the session it was told for only', () => {
  notePersonName('a', undefined) // an older server
  expect(personNameOf('a')).toBeUndefined()
  notePersonName('a', 'Anna')
  expect([personNameOf('a'), personNameOf('b'), personNameOf(null)]).toEqual(['Anna', undefined, undefined])
  notePersonName('b', null)
  expect([personNameOf('a'), personNameOf('b')]).toEqual([undefined, null])
})
