import {describe, expect, it} from 'vitest'
import {STRINGS, type StringKey} from '../i18n'
import {runTitle} from './runTitle'

const t = (lang: 'hu' | 'en') => (k: StringKey) => STRINGS[lang][k];

describe('runTitle', () => {
    it.each([['2', '2. pálya', 'Run 2'], ['14', '14. pálya', 'Run 14'], ['8b', '8b pálya', 'Run 8b'], ['12A', '12A pálya', 'Run 12A']])(
        'calls the bare number %s a run', (name, hu, en) => {
            expect(runTitle(name, t('hu'))).toBe(hu);
            expect(runTitle(name, t('en'))).toBe(en);
        });
    it.each(['18 · Märchenwald', 'Cir', '4er', 'Hang', '', '1234b', 'b8'])('leaves the name "%s" alone', name => {
        expect(runTitle(name, t('hu'))).toBe(name);
        expect(runTitle(name, t('en'))).toBe(name);
    });
});
