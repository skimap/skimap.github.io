import {describe, expect, it} from 'vitest'
import type {Member} from './client'
import {splitNews} from './splitNews'

const mem = (id: string, o: Partial<Member> = {}): Member => ({id, name: id, lat: null, lon: null, acc: null, age: 0, eta: null, ...o})
const NOW = 1_000_000

describe('splitNews', () => {
  const all = [mem('me', {way: 'easy', due: 700}), mem('Peti', {way: 'hard', due: 400}), mem('Anna', {way: 'hard', due: 500, age: 20}), mem('Bo')]
  it('puts each on their way, the own one first, with the time of the last one', () => {
    const n = splitNews(all, 'me', 'easy', 100, NOW)
    expect(n.groups).toEqual([
      {way: 'easy', mine: true, names: [], at: NOW + 600_000, there: false},
      {way: 'hard', mine: false, names: ['Peti', 'Anna'], at: NOW + 400_000, there: false},
    ])
    expect([n.waiting, n.last, n.allThere]).toEqual([['Bo'], NOW + 600_000, false])
  })
  it('keeps the same time of day while the news ages, also after it has passed', () => {
    const at = (elapsed: number) => splitNews(all, 'me', 'easy', elapsed, NOW + elapsed * 1000).groups[1].at
    expect([at(0), at(300), at(3000)]).toEqual([NOW + 500_000, NOW + 500_000, NOW + 500_000])
  })
  it('names whose news is old, but not who has got there', () => {
    const n = splitNews([all[0], mem('Peti', {way: 'hard', due: -60, age: 700}), mem('Anna', {way: 'hard', due: 0, there: true, age: 900})], 'me', 'easy', 50, NOW)
    expect(n.old).toEqual([{name: 'Peti', min: 12}])
    expect(n.groups[1].there).toBe(false)
  })
  it('does not show the time of the way that the person has just left', () => {
    expect(splitNews(all, 'me', 'hard', 0, NOW).groups).toEqual([{way: 'hard', mine: true, names: ['Peti', 'Anna'], at: NOW + 500_000, there: false}])
  })
  it('knows when everybody is there, and that one person alone is not everybody', () => {
    const there = {due: 0, there: true}
    expect(splitNews([mem('me', {way: 'easy', ...there}), mem('Peti', {way: 'hard', ...there})], 'me', 'easy', 0, NOW)).toMatchObject({allThere: true, last: null})
    expect(splitNews([mem('me', {way: 'easy', ...there})], 'me', 'easy', 0, NOW).allThere).toBe(false)
  })
})
