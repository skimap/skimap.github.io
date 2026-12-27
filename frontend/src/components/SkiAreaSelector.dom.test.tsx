// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import SkiAreaSelector from './SkiAreaSelector'

afterEach(() => { cleanup(); localStorage.clear() })
const areas: Record<string, [number, number]> = {Arabba: [46.5, 11.9], Kaprun: [47.2, 12.7], Stubai: [47, 11.1]}
const names = () => screen.getAllByRole('option').map(o => o.textContent!.match(/Arabba|Kaprun|Stubai/)![0])
const choose = (name: string) => {
    fireEvent.keyDown(screen.getByRole('combobox'), {key: 'ArrowDown'})
    fireEvent.click(screen.getByRole('option', {name: new RegExp(name)}))
}

it('is empty again after a pick, because the line under it has the name', () => {
    const onSelect = vi.fn()
    render(<LangProvider><SkiAreaSelector areas={areas} onSelect={onSelect} recents/></LangProvider>)
    choose('Kaprun')
    expect(onSelect).toHaveBeenCalledWith([47.2, 12.7], 'Kaprun')
    expect(screen.queryByText('Kaprun')).toBeNull()
})
it('lists what was picked last first, also on the next visit', () => {
    const {unmount} = render(<LangProvider><SkiAreaSelector areas={areas} onSelect={vi.fn()} recents/></LangProvider>)
    choose('Stubai')
    fireEvent.keyDown(screen.getByRole('combobox'), {key: 'ArrowDown'})
    expect(names()).toEqual(['Stubai', 'Arabba', 'Kaprun'])
    unmount()
    render(<LangProvider><SkiAreaSelector areas={areas} onSelect={vi.fn()} recents/></LangProvider>)
    fireEvent.keyDown(screen.getByRole('combobox'), {key: 'ArrowDown'})
    expect(names()).toEqual(['Stubai', 'Arabba', 'Kaprun'])
})
it('remembers nothing where that is not wanted', () => {
    render(<LangProvider><SkiAreaSelector areas={areas} onSelect={vi.fn()}/></LangProvider>)
    choose('Stubai')
    expect(localStorage.length).toBe(0)
})
