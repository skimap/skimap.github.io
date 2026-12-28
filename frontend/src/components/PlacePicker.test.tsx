// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import {parseRoutes} from '../route/graph'
import PlacePicker from './PlacePicker'

const g = parseRoutes({format: 2, ids: [], nodes: [[12, 47], [12, 47.02]], runs: [['Gipfelbahn', null]], edges: [[0, 1, 0, 100, null, 0, 0, -1]], geoms: []})
afterEach(cleanup)
const show = (onPick: (at: [number, number], name?: string) => void) => render(<LangProvider><PlacePicker graph={g} centre={() => [47, 12]} onPick={onPick}/></LangProvider>)

it('chooses an end of a lift by its name', () => {
    const onPick = vi.fn()
    show(onPick)
    fireEvent.change(screen.getByRole('searchbox'), {target: {value: 'gipf'}})
    const rows = screen.getAllByText('Gipfelbahn')
    expect(rows).toHaveLength(2)
    fireEvent.click(rows[1])
    expect(onPick).toHaveBeenCalledWith([47.02, 12], 'Gipfelbahn', undefined)
    fireEvent.change(screen.getByRole('searchbox'), {target: {value: 'zzz'}})
    expect(screen.getByRole('status')).toBeTruthy()
})
it('takes the middle of the map', () => {
    const onPick = vi.fn()
    show(onPick)
    fireEvent.click(screen.getByRole('button'))
    expect(onPick).toHaveBeenCalledWith([47, 12])
})
it('takes the first one with Enter, with its name', () => {
    const onPick = vi.fn()
    show(onPick)
    fireEvent.change(screen.getByRole('searchbox'), {target: {value: 'gipf'}})
    fireEvent.keyDown(screen.getByRole('searchbox'), {key: 'Enter'})
    expect(onPick.mock.calls[0][1]).toBe('Gipfelbahn')
})

it('offers a lift once, as a whole, when it is to be avoided', () => {
    const onPick = vi.fn()
    const line = parseRoutes({format: 2, ids: [], nodes: [[12, 47], [12, 47.02]], runs: [['Gipfelbahn', null]], edges: [[0, 1, 0, 100, null, 0, 0, 0]], geoms: [[[12, 47], [12, 47.02]]]})
    render(<LangProvider><PlacePicker avoid graph={line} centre={() => [47, 12]} onPick={onPick}/></LangProvider>)
    fireEvent.change(screen.getByRole('searchbox'), {target: {value: 'gipf'}})
    const rows = screen.getAllByText('Gipfelbahn')
    expect(rows).toHaveLength(1)
    fireEvent.click(rows[0])
    expect(onPick).toHaveBeenCalledWith([expect.any(Number), 12], 'Gipfelbahn', 'lift')
})
