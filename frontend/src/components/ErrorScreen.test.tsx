// @vitest-environment jsdom
import {render, screen} from '@testing-library/react'
import {expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import ErrorScreen from './ErrorScreen'

it('leaves a sentence and a button when a part of the page fails', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Bad = () => { throw new TypeError('x') }
    render(<LangProvider><ErrorScreen><Bad/></ErrorScreen></LangProvider>)
    expect(screen.getByRole('alert').textContent!.length).toBeGreaterThan(20)
    expect(screen.getByRole('button')).toBeTruthy()
})
