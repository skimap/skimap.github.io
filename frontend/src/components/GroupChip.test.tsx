import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import GroupChip from './GroupChip'
import {STRINGS} from '../i18n'

// no provider: the default language, Hungarian
const html = (props: Partial<Parameters<typeof GroupChip>[0]> = {}) =>
    renderToStaticMarkup(<GroupChip status="sharing" count={2} noPosition={false} onClick={() => {}} {...props}/>);

describe('GroupChip', () => {
    it('counts friends while sharing', () => {
        expect(html()).toContain('Megosztva 2 fővel');
    });
    it('does not claim sharing while my position is not going out', () => {
        const h = html({noPosition: true});
        expect(h).toContain('A helyzeted nem kerül megosztásra');
        expect(h).not.toContain('Megosztva');
        expect(STRINGS.en['live.noPosition']).toBe("Your position isn't being shared");
    });
});
