import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import MapControls from './MapControls'

describe('MapControls', () => {
    it('is the location control alone: no layers and no more button', () => {
        const h = renderToStaticMarkup(<MapControls locate={<span data-testid="locate"/>}/>);
        expect(h).toContain('data-testid="locate"');
        // the location button's message hangs under this box, not over the line beside it
        expect(h).toMatch(/map-controls" class="relative /);
        expect(h).not.toContain('data-testid="layers"');
        expect(h).not.toContain('data-testid="more"');
    });
});
