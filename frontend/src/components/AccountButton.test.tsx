import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import AccountButton, {accountInitial} from './AccountButton'
import {STRINGS} from '../i18n'

const noop = () => {};

describe('accountInitial', () => {
    it('is the first letter, upper case, of what the client knows', () => {
        expect(accountInitial('anna')).toBe('A');
        expect(accountInitial('  éva ')).toBe('É');
    });
    it('is null when there is nothing to take a letter from', () => {
        expect(accountInitial(undefined)).toBeNull();
        expect(accountInitial('')).toBeNull();
        expect(accountInitial('  42')).toBeNull();
    });
});

describe('AccountButton', () => {
    it('is a labelled round button', () => {
        const h = renderToStaticMarkup(<AccountButton signedIn={false} initial={null} onClick={noop}/>);
        expect(h).toContain(`aria-label="${STRINGS.hu['account.open']}"`);
        expect(h).toContain('rounded-full');
        expect(h).toContain('<svg');
    });
    it('shows the initial when signed in with one', () => {
        const h = renderToStaticMarkup(<AccountButton signedIn initial="A" onClick={noop}/>);
        expect(h).toContain('>A<');
        expect(h).not.toContain('<svg');
    });
    it('shows the person icon, not a letter, when signed in without one', () => {
        const h = renderToStaticMarkup(<AccountButton signedIn initial={null} onClick={noop}/>);
        expect(h).toContain('<svg');
    });
    it('has the account name in both languages', () => {
        expect(STRINGS.en['account.open']).toBe('Account');
        expect(STRINGS.hu['account.open']).toBe('Fiók');
    });
});
