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
    it('shows the meeting point instead of the count', () => {
        const h = html({meet: {min: 9}});
        expect(h).toContain('Találkozó · 9 perc');
        expect(h).not.toContain('Megosztva');
        const u = html({meet: {min: null}});
        expect(u).toContain('Találkozó');
        expect(u).not.toContain('Találkozó ·');
        expect(u).not.toContain('Megosztva');
    });
    it('shows a time of day where the group splits up', () => {
        expect(html({meet: {min: null, time: '14:22'}})).toContain('Találkozó · ≈14:22');
    });
    it('keeps the no-position and offline texts above a meeting point', () => {
        const h = html({meet: {min: 9}, noPosition: true});
        expect(h).toContain('A helyzeted nem kerül megosztásra');
        expect(h).not.toContain('Találkozó');
        expect(html({meet: {min: 9}, status: 'offline'})).toContain('Nincs kapcsolat a csoporttal');
    });
});
