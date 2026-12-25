import {describe, expect, it} from 'vitest'
import {toastMs} from './toastTime'

describe('toastMs', () => {
    it('gives a long message longer, within limits', () => {
        expect(toastMs('ok')).toBe(4000)
        expect(toastMs('a'.repeat(60))).toBe(6200)
        expect(toastMs('a'.repeat(500))).toBe(10_000)
    })
})
