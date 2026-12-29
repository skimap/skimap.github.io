// @vitest-environment jsdom
import {act, cleanup, render} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {Rolling} from './Rolling'

let anims: {onfinish: (() => void) | null; cancel: () => void}[] = [], calm = false
beforeEach(() => {
    anims = []; calm = false
    vi.stubGlobal('matchMedia', () => ({matches: calm}))
    Element.prototype.animate = () => { const a = {onfinish: null, cancel: () => {}}; anims.push(a); return a as unknown as Animation }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete (Element.prototype as {animate?: unknown}).animate })

it('rolls only the words that changed, and reads as the new line at once', () => {
    const {container, rerender} = render(<Rolling text="25 perc · érkezés 09:25"/>)
    expect(container.innerHTML).toBe('25 perc · érkezés 09:25')
    rerender(<Rolling text="27 perc · érkezés 09:27"/>)
    expect(container.textContent).toBe('27 perc · érkezés 09:27')
    expect([...container.querySelectorAll('.rolls')].map(e => [e.getAttribute('data-old'), e.textContent])).toEqual([['25', '27'], ['09:25', '09:27']])
    act(() => anims.find(a => a.onfinish)!.onfinish!())
    expect(container.innerHTML).toBe('27 perc · érkezés 09:27')
})
it('changes at once with less motion', () => {
    calm = true
    const {container, rerender} = render(<Rolling text="25 perc"/>)
    rerender(<Rolling text="27 perc"/>)
    expect(container.innerHTML).toBe('27 perc')
})
