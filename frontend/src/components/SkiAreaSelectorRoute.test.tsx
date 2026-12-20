import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import SkiAreaSelector from './SkiAreaSelector'
import {STRINGS} from '../i18n'

const props = {areas: {}, onSelect: () => {}};

describe('SkiAreaSelector route button', () => {
    it('shows a labelled route button inside the field when given a handler', () => {
        const h = renderToStaticMarkup(<SkiAreaSelector {...props} onRoute={() => {}}/>);
        expect(h).toContain('data-testid="search-route"');
        expect(h).toContain(`aria-label="${STRINGS.hu['route.title']}"`);
    });
    it('has none without one (no routing on this map)', () => {
        const h = renderToStaticMarkup(<SkiAreaSelector {...props}/>);
        expect(h).not.toContain('search-route');
    });
});
