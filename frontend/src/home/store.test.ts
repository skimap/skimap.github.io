import {expect, it} from 'vitest'
import {readBoard, readHome} from './store'

it('reads a home, and nothing out of anything else', () => {
    expect(readHome('{"at":[46.5,11.8],"label":"Hotel"}')).toEqual({at: [46.5, 11.8], label: 'Hotel'})
    expect(readHome('{"at":[46.5,11.8]}')).toEqual({at: [46.5, 11.8], label: null})
    expect(readHome('{"at":[46.5,11.8],"label":"Cir","lift":{"id":"a","name":"Cir"}}')).toEqual({at: [46.5, 11.8], label: 'Cir', lift: {id: 'a', name: 'Cir'}})
    for (const raw of [null, '', '{', '[]', '{"at":[1]}', '{"at":["a","b"]}', '{"at":[99,1]}']) expect(readHome(raw)).toBeNull()
})
it('the time from the board is of today', () => {
    expect(readBoard('{"day":"2026-12-30","at":"15:45"}', '2026-12-30')).toBe('15:45')
    expect(readBoard('{"day":"2026-12-29","at":"15:45"}', '2026-12-30')).toBeNull()
    expect(readBoard('{"day":"2026-12-30","at":"soon"}', '2026-12-30')).toBeNull()
})
