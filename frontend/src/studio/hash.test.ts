import {expect, it} from 'vitest'
import {parseStudioHash, studioHash, type StudioRoute} from './hash'

it.each([
  [{view: 'resort', resort: 'Kaprun - Kitzsteinhorn/Maiskogel'}, '#r=Kaprun%20-%20Kitzsteinhorn%2FMaiskogel'],
  [{view: 'resort', resort: 'Sölden'}, '#r=S%C3%B6lden'],
  [{view: 'resort', resort: null}, '#unknown'], [{view: 'changes'}, '#changes'], [{view: 'bin'}, '#bin'], [{view: 'list'}, ''],
] as const)('round-trips %j', (route, hash) => {
  expect(studioHash(route as StudioRoute)).toBe(hash)
  expect(parseStudioHash(hash)).toEqual(route)
})
it('falls back to the list', () => expect(parseStudioHash('#r=%E0%A4%A')).toEqual({view: 'list'}))
it('falls back to the list for anything else', () => expect(parseStudioHash('#nonsense')).toEqual({view: 'list'}))
