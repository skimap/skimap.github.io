import {describe, expect, it, vi} from 'vitest'

vi.mock('./day/client', () => ({DAY_URL: 'https://day.test'}))
const {oopsOf, placeOf, reportOops} = await import('./oops')

const broken = () => { const e = new TypeError('cannot read "secret name" of undefined'); e.stack = 'TypeError: cannot read "secret name"\n    at f (https://siterkep.hu/assets/index-AbC1.js:12:345)\n    at g'; return e }

describe('the report of a mistake', () => {
    it('names the version, the kind and the place, and never the text', () => {
        expect(oopsOf(broken(), 'abc 2026-12-25')).toEqual({version: 'abc 2026-12-25', kind: 'TypeError', at: 'index-AbC1.js:12:345'})
        expect(placeOf('no file here')).toBe('')
    })
    it('goes out at most three times, and not without a place', () => {
        const send = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(null, {status: 204}))
        reportOops('text', send)
        expect(send).not.toHaveBeenCalled()
        for (let i = 0; i < 5; i++) reportOops(broken(), send)
        expect(send).toHaveBeenCalledTimes(3)
        expect(send.mock.calls[0][0]).toBe('https://day.test/day/oops')
        expect(String(send.mock.calls[0][1]?.body)).not.toContain('secret')
    })
})
