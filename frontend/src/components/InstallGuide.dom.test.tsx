// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {STRINGS} from '../i18n'
import InstallGuide from './InstallGuide'

afterEach(cleanup)

it('a tap opens the steps and brings them into view, a second tap closes them', () => {
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    render(<InstallGuide t={k => STRINGS.en[k]}/>);
    const row = screen.getByRole('button', {name: 'Install on iPhone or iPad'});
    expect(into).not.toHaveBeenCalled();
    fireEvent.click(row);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(into).toHaveBeenCalledTimes(1);
    fireEvent.click(row);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(into).toHaveBeenCalledTimes(1);
});
