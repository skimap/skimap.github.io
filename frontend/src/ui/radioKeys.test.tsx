// @vitest-environment jsdom
import {fireEvent, render, screen} from '@testing-library/react'
import {useState} from 'react'
import {expect, it} from 'vitest'
import {Segmented} from './Segmented'

it('arrow keys move the choice, round the ends, and Tab stops at the chosen one only', () => {
    const Two = () => {
        const [v, set] = useState('a')
        return <Segmented label="x" value={v} onChange={set} options={[{value: 'a', label: 'A'}, {value: 'b', label: 'B'}, {value: 'c', label: 'C'}]}/>
    }
    render(<Two/>)
    const chosen = () => screen.getAllByRole('radio').filter(r => r.getAttribute('aria-checked') === 'true').map(r => r.textContent)
    screen.getByRole('radio', {name: 'A'}).focus()
    fireEvent.keyDown(document.activeElement!, {key: 'ArrowRight'})
    expect(chosen()).toEqual(['B'])
    expect(document.activeElement!.textContent).toBe('B')
    fireEvent.keyDown(document.activeElement!, {key: 'ArrowLeft'})
    fireEvent.keyDown(document.activeElement!, {key: 'ArrowLeft'})
    expect(chosen()).toEqual(['C'])
    expect(screen.getAllByRole('radio').map(r => r.tabIndex)).toEqual([-1, -1, 0])
})
