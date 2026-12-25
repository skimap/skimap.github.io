// @vitest-environment jsdom
import {describe, expect, it} from 'vitest'
import {clearOf, covered} from './freeMap'

const pad = {top: 90, left: 60, right: 60, bottom: 60}

describe('clearOf', () => {
    it('keeps clear of the message line and the open key', () => {
        expect(clearOf(pad, {top: 120, left: 280}, 1280, 800)).toEqual({top: 144, left: 304, right: 60, bottom: 60})
        expect(clearOf(pad, {top: 0, left: 0}, 1280, 800)).toEqual(pad)
    })
    it('leaves the map some room', () => {
        expect(clearOf({...pad, bottom: 330}, {top: 300, left: 280}, 600, 660)).toEqual({top: 170, left: 60, right: 60, bottom: 330})
    })
})

it('covered reads nothing where neither shows', () => {
    expect(covered()).toEqual({top: 0, left: 0})
})
