import {describe, expect, it} from 'vitest'
import {parseReport, parseTies, type ResortStatus} from '../status/status'
import type {MissingRun, Resort, ResortRun} from './resorts'
import {isSteeper, liftsOf, openOf, slopesOf} from './signs'

const NOW = new Date('2026-12-28T15:00:00+01:00')
const run = (name: string, over: Partial<ResortRun> = {}): ResortRun =>
    ({name, signed: 1, len: 400, avg: 23, max: 38, sections: 2, steeper: 0, rec: 3, at: name, c: [14.9, 47.7], ...over})
const gone = (name: string): MissingRun => ({name, signed: 0, c: [14.8, 47.6]})
const resort = (runs: ResortRun[], missing?: MissingRun[]): Resort =>
    ({id: 'h', slug: 'hochkar', name: 'Hochkar', box: [14.8, 47.6, 15, 47.8], recordings: 5, marked: 21, runs, missing})
const known = (r: [string, string, string][], ties = {}, report = {}): ResortStatus => ({
    ties: parseTies({format: 1, resorts: [{key: 'at/a', name: 'A', ...ties}]})[0],
    report: parseReport({open: 'open', at: '2026-12-28T13:40:00+01:00', r, ...report})!})
const brief = (all: ReturnType<typeof slopesOf>) => all.map(s => [s.no, s.name, s.state, s.run?.name ?? null, s.recorded])

describe('the slopes', () => {
    it('are the reported ones with our numbers, by the number on the sign or by the whole name', () => {
        const got = slopesOf(resort([run('2 · Rote'), run('Skiweg')], [gone('10 · Blaue')]), [known([['10', 'easy', 'o'], ['2 Rote Abfahrt', 'difficult', 'c'], ['Skiweg', '', 'u']])])
        expect(brief(got)).toEqual([['2', 'Rote Abfahrt', 'c', '2 · Rote', true], ['10', 'Blaue', 'o', null, false], [null, 'Skiweg', 'u', 'Skiweg', true]])
        expect(got.map(s => s.grade)).toEqual([2, 0, 1]) // the report's colour first
        expect(got[1].spot).toEqual([14.8, 47.6])
    })
    it('are found by the lines of the map where the names do not help', () => {
        const ours = resort([run('1 · Nord'), run('1 · Süd', {signed: null}), run('Almabfahrt')])
        const runs = {1: ['1 · Süd'], Familien: ['Almabfahrt'], Neu: ['constructor']}
        expect(brief(slopesOf(ours, [known([['1', 'easy', 'o'], ['Familien', 'easy', 'o'], ['Neu', 'easy', 'o']], {runs})])))
            .toEqual([['1', 'Nord', null, '1 · Nord', true], ['1', 'Süd', 'o', '1 · Süd', true], [null, 'Familien', 'o', 'Almabfahrt', true], [null, 'Neu', 'o', null, null]])
    })
    it('say nothing of a slope that could be either of two, or that our map does not have', () => {
        const got = slopesOf(resort([run('1 · Nord'), run('1 · Süd')]), [known([['1', 'easy', 'o'], ['constructor', 'easy', 'o']])])
        expect(got.filter(s => s.state).map(s => [s.run, s.recorded])).toEqual([[null, null], [null, null]])
    })
    it('may share one run of ours, which is not shown again', () => {
        expect(brief(slopesOf(resort([run('5 · Lang')]), [known([['5 oben', 'easy', 'o'], ['5 unten', 'easy', 'c']])])))
            .toEqual([['5', 'oben', 'o', '5 · Lang', true], ['5', 'unten', 'c', '5 · Lang', true]])
    })
    it('are ours alone where nobody reports; estimates are not recordings', () => {
        expect(brief(slopesOf(resort([run('', {rec: 0}), run('3', {rec: 0})]), []))).toEqual([['3', '', null, '3', false], [null, '', null, '', false]])
    })
    it('are steeper than marked only by enough recordings and a marked colour', () => {
        const steep = (over: Partial<ResortRun>) => isSteeper(slopesOf(resort([run('1', {steeper: 1, ...over})]), [])[0])
        expect([steep({}), steep({rough: true}), steep({signed: null}), steep({steeper: 0})]).toEqual([true, false, false, false])
    })
})

it('sorts the lifts by kind, with their hours and their place on the map', () => {
    const ties = {lifts: {'C1 Bahn': ['aaaaaaaaa1']}, spots: {'C1 Bahn': [11, 47]}, hours: {'C1 Bahn': ['2026-12-05', '2027-04-11', '08:15', '16:30'], Zu: ['2026-12-05', '2027-04-11', '08:15', '16:30']}}
    const got = liftsOf([known([], ties, {l: [['Zu', 'drag_lift', 'c'], ['C1 Bahn', 'gondola', 'o'], ['Seil', 'rope_tow', 'o']]})], NOW)
    expect(got.map(l => [l.no, l.name, l.tab, l.hours, l.line, l.spot])).toEqual([
        ['C1', 'Bahn', 'cabin', '08:15–16:30', 'aaaaaaaaa1', [11, 47]], [null, 'Seil', 'other', null, null, null], [null, 'Zu', 'drag', null, null, null]])
})

it('counts what is open by the resorts, else by their lists', () => {
    const list = known([['1', '', 'o'], ['2', '', 'c']]), counted = known([], {}, {slopes: [3, 9]})
    expect([openOf([list, counted], 'slopes'), openOf([list], 'slopes'), openOf([list], 'lifts'), openOf([], 'slopes')]).toEqual([[4, 11], [1, 2], null, null])
})
