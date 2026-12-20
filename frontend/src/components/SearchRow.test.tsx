import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import SearchRow from './SearchRow'
import AccountButton from './AccountButton'
import {STRINGS} from '../i18n'

describe('SearchRow', () => {
    it('puts the account button beside the search on a phone, 44 px wide', () => {
        const h = renderToStaticMarkup(<SearchRow account={<AccountButton signedIn={false} initial={null} size="phone" onClick={() => {}}/>}><input data-testid="s"/></SearchRow>);
        expect(h).toContain('data-testid="account-button"');
        expect(h).toContain(`aria-label="${STRINGS.hu['account.open']}"`);
        expect(h).toContain('w-11 h-11');
        expect(h.indexOf('data-testid="s"')).toBeLessThan(h.indexOf('data-testid="account-button"'));
        expect(h).toContain('flex-1 min-w-0');
    });
    it('is just the search without one', () => {
        const h = renderToStaticMarkup(<SearchRow><input data-testid="s"/></SearchRow>);
        expect(h).not.toContain('account-button');
    });
});
