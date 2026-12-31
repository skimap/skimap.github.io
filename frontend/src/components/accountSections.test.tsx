import {describe, expect, it} from 'vitest'
import {STRINGS, type StringKey} from '../i18n'
import {accountSections} from './accountSections'
import type {AccountStatus} from './accountStatus'

const t = (k: StringKey) => STRINGS.en[k]
const loading = {state: 'loading'} as const, absent = {state: 'absent'} as const
const NOW = new Date(2026, 11, 29, 12)
const nothing: AccountStatus = {days: loading, speed: loading, key: loading, limits: loading, build: loading, backup: loading, room: loading, snow: loading, setSpeed: () => {}, setKey: () => {}, retry: () => {}}
const sections = (status: Partial<AccountStatus> = {}, o: Partial<Parameters<typeof accountSections>[0]> = {}) =>
  accountSections({status: {...nothing, ...status}, owner: false, editor: false, reportCount: 0, paused: false, ios: false, shortcut: '', now: NOW, ...o}, t)
const ids = (...a: Parameters<typeof sections>) => sections(...a).map(s => s.id)
const row = (id: string, ...a: Parameters<typeof sections>) => sections(...a).find(s => s.id === id)

describe('the sections of Account', () => {
  it('are few for a visitor, more for an editor and the owner', () => {
    expect(ids()).toEqual(['days', 'speed', 'limits', 'signIn'])
    expect(ids({}, {editor: true})).toEqual(['days', 'speed', 'limits', 'signIn', 'studio'])
    expect(ids({}, {owner: true})).toEqual(['days', 'speed', 'shortcut', 'limits', 'signIn', 'reports', 'site', 'snow', 'studio'])
    expect(row('studio', {}, {editor: true})).toMatchObject({group: 'site', href: '/studio/'})
  })
  it('leave out what an older server does not know', () => {
    expect(ids({speed: absent, limits: absent, key: absent, snow: absent}, {owner: true})).toEqual(['days', 'signIn', 'reports', 'site', 'studio'])
  })
  it('have the shortcut on an iPhone once it exists, and wherever there is a key', () => {
    expect(ids({}, {ios: true, shortcut: 'https://x'})).toContain('shortcut')
    expect(ids({}, {ios: true})).not.toContain('shortcut')
    const key = {made: '2026-12-01', used: null, days: 0}
    expect(row('shortcut', {key: {state: 'ready', data: key}})).toMatchObject({value: 'On'})
    expect(row('shortcut', {key: {state: 'ready', data: null}}, {owner: true})).toMatchObject({value: 'Off'})
  })
  it('show no value before the server answered', () => {
    expect(sections({}, {owner: true, reportCount: 3}).filter(s => s.value).map(s => [s.id, s.value])).toEqual([['reports', '3']])
  })
  it('warn about a limit only when it is near or reached', () => {
    const limits = (used: number) => ({limits: {state: 'ready' as const, data: {resets: 0, account: [{what: 'days', used, max: 100}], network: []}}})
    expect(row('limits', limits(10))?.value).toBeUndefined()
    expect(row('limits', limits(85))).toMatchObject({value: 'Almost reached', tone: 'near'})
    expect(row('limits', limits(100))).toMatchObject({value: 'Reached', tone: 'bad'})
  })
  it('count what is wrong with the site', () => {
    const build = {build: {state: 'ready' as const, data: {state: 'failed' as const, started: null, finished: null}}}
    expect(row('site', build, {owner: true})).toMatchObject({value: '1 problem', tone: 'bad'})
    expect(row('site', {...build, room: {state: 'ready', data: {count: 9, max: 10}}}, {owner: true})).toMatchObject({value: '2 problems', tone: 'bad'})
  })
})
