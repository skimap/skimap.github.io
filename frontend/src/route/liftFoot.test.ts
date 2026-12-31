import {expect, it} from 'vitest'
import {parseRoutes} from './graph'
import {liftFoot} from './liftFoot'

// Two sections of one gondola, which also takes skiers down, and a chairlift that crosses the upper one.
const g = parseRoutes({format: 2, nodes: [[12, 47], [12.01, 47], [12.02, 47], [12.015, 46.995], [12.015, 47.005]],
    runs: [['Bahn', null, 1], ['Sessel', null, 0]], lines: ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc'],
    geoms: [[[12, 47], [12.01, 47]], [[12.01, 47], [12.02, 47]], [[12.015, 46.995], [12.015, 47.005]]],
    edges: [[0, 1, 0, 300, null, 0, 0, 0, [0]], [1, 2, 0, 300, null, 0, 0, 1, [1]], [3, 4, 0, 300, null, 0, 1, 2, [2]]]})
const bahn = {id: 'aaaaaaaaaa' + 'f'.repeat(30), name: 'Bahn'}

it('leads to where the tapped section of the lift begins', () => {
    expect(liftFoot(g, bahn, [47, 12.004])).toEqual([47, 12])
    expect(liftFoot(g, bahn, [47, 12.018])).toEqual([47, 12.01])
})
it('knows the lift by its id where the network calls it something else, and never takes one that crosses it', () => {
    expect(liftFoot(g, {id: 'cccccccccc0', name: '6er Sessel'}, [47, 12.0151])).toEqual([46.995, 12.015])
    expect(liftFoot(g, bahn, [47, 12.015])).toEqual([47, 12.01])
})
it('is unknown for a lift that the network does not have there', () => {
    expect(liftFoot(g, {id: 'dddddddddd', name: 'Neu'}, [47, 12.004])).toBeNull()
    expect(liftFoot(g, bahn, [47.01, 12.004])).toBeNull()
})
