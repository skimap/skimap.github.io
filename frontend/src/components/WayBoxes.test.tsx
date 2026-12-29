// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import WayBoxes, {stripPieces, type WayInfo} from './WayBoxes'
import type {Step} from '../route/graph'

afterEach(cleanup)
const step = (over: Partial<Step> = {}): Step => ({kind: 'ski', name: '1', time: 60, grade: 20, coords: [[12, 47], [12, 47.01]], startOffset: 0, est: false, run: 0, runGrade: null, ...over})
const way = (min: number, over: Partial<WayInfo> = {}): WayInfo => ({way: {ok: true, steps: [step()], total: min * 60, lifts: 1, steepest: 31.4, steepestEst: false}, sun: null, closed: false, ...over})

describe('WayBoxes', () => {
    it('has a box for each way, with the minutes, lifts, steepest part and sun, and chooses it', () => {
        const onChoose = vi.fn()
        render(<WayBoxes lang="en" ways={[way(18, {sun: 0.62}), way(21)]} chosen={0} onChoose={onChoose}/>)
        const [a, b] = screen.getAllByRole('radio')
        expect(a.getAttribute('aria-checked')).toBe('true')
        expect(a.textContent).toContain('18 min')
        expect(a.textContent).toContain('31%')
        expect(a.textContent).toContain('60%')
        expect(b.textContent).not.toContain('60%')
        fireEvent.click(b)
        expect(onChoose).toHaveBeenCalledWith(1)
    })
    it('says how long a way is on foot, but not for a few steps', () => {
        const walks = (time: number) => { const w = way(18); w.way.steps = [step({kind: 'walk', time}), step()]; return w }
        render(<WayBoxes lang="hu" ways={[walks(215), walks(40)]} chosen={0} onChoose={() => {}}/>)
        const [a, b] = screen.getAllByRole('radio')
        expect(a.textContent).toContain('4 perc')
        expect(a.getAttribute('aria-label')).toContain('4 perc gyalog')
        expect(b.getAttribute('aria-label')).not.toContain('gyalog')
    })
    it('has nothing to choose with one way: only its strip', () => {
        render(<WayBoxes lang="hu" ways={[way(18)]} chosen={0} onChoose={() => {}}/>)
        expect(screen.queryByRole('radio')).toBeNull()
        expect(screen.getByTestId('way-one')).toBeTruthy()
    })
    it('tells a screen reader that a lift will have closed', () => {
        render(<WayBoxes lang="en" ways={[way(18), way(21, {closed: true})]} chosen={0} onChoose={() => {}}/>)
        expect(screen.getAllByRole('radio')[1].getAttribute('aria-label')).toContain('close')
    })
    it('comes up when it is found, not again when the sheet takes another size', () => {
        const ways = [way(18), way(21)], boxes = <WayBoxes lang="en" ways={ways} chosen={0} onChoose={() => {}}/>
        render(boxes)
        expect(screen.getByTestId('ways').className).toContain('ways-enter')
        cleanup()
        render(boxes)
        expect(screen.getByTestId('ways').className).not.toContain('ways-enter')
    })
    it('shows nothing for somebody who is there already', () => {
        const none = way(0); none.way.steps = []
        const {container} = render(<WayBoxes lang="en" ways={[none]} chosen={0} onChoose={() => {}}/>)
        expect(container.innerHTML).toBe('')
    })
})

it('stripPieces joins neighbours of one look', () => {
    expect(stripPieces([step(), step({grade: 21}), step({kind: 'lift'}), step()]).map(p => p.time)).toEqual([120, 60, 60])
})
