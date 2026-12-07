import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {OfflineBody, type OfflineBodyProps} from './OfflineSheet'

const noop = () => {};
const BASE: OfflineBodyProps = {
    available: true, offline: false, lang: 'en',
    area: {name: 'Hochkönig', bytes: 23e6, state: 'new', updateBytes: 0},
    progress: null, result: null, saved: [], confirming: null, usage: null, iosHint: false, canInstall: false,
    onSave: noop, onCancel: noop, onDelete: noop, onConfirm: noop, onInstall: noop,
};
const html = (p: Partial<OfflineBodyProps>, hu = false) =>
    renderToStaticMarkup(<OfflineBody {...BASE} {...p} lang={hu ? 'hu' : 'en'}/>);

describe('OfflineBody', () => {
    it('offers to save an area that is not saved', () => {
        const h = html({});
        expect(h).toContain('Hochkönig');
        expect(h).toContain('Save offline · 23 MB');
    });
    it('shows the progress and Cancel while saving', () => {
        const h = html({progress: 0.41});
        expect(h).toContain('Saving… 41%');
        expect(h).toContain('Cancel');
        expect(h).not.toContain('Save offline');
    });
    it('offers the update of an outdated area', () => {
        const h = html({area: {name: 'Hochkönig', bytes: 23e6, state: 'outdated', updateBytes: 4e6}});
        expect(h).toContain('Update (4 MB)');
    });
    it('says an up to date area is saved', () => {
        const h = html({area: {name: 'Hochkönig', bytes: 23e6, state: 'current', updateBytes: 0}});
        expect(h).toContain('Saved ✓');
        expect(h).not.toContain('Save offline');
    });
    it('offers to resume a partial download', () => {
        expect(html({area: {name: 'Hochkönig', bytes: 23e6, state: 'partial', updateBytes: 0}})).toContain('Resume download');
    });
    it('disables saving offline and says why', () => {
        const h = html({offline: true});
        expect(h).toContain('Connect to the internet to save');
        expect(h).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*Save offline/);
    });
    it('shows only the unavailable text and the install section without a store', () => {
        const h = html({available: false, iosHint: true, usage: 5e6});
        expect(h).toContain('Saving maps is not available in this browser');
        expect(h).toContain('Add to Home Screen');
        expect(h).not.toContain('Saved areas');
        expect(h).not.toContain('Using');
        expect(h).not.toContain('Hochkönig');
    });
    it('asks to zoom in when there is no area', () => {
        expect(html({area: null})).toContain('Zoom in on a ski area to save it');
    });
    it('shows the result messages', () => {
        expect(html({result: {status: 'full'}})).toContain('Phone storage full');
        expect(html({result: {status: 'no-space', needBytes: 80e6}})).toContain('Not enough space: 80 MB needed');
        expect(html({result: {status: 'error', error: new Error('x')}})).toContain('Download failed. Try again.');
    });
    it('lists saved areas with size, date and an inline delete confirm', () => {
        const saved = [{name: 'Hintertux', bytes: 0.2e6, savedAt: Date.UTC(2026, 11, 7, 12), updateBytes: 3e6}];
        const h = html({saved});
        expect(h).toContain('Saved areas');
        expect(h).toContain('Hintertux');
        expect(h).toContain('1 MB');
        expect(h).toContain(new Date(saved[0].savedAt).toLocaleDateString('en'));
        expect(h).toContain('Update (3 MB)');
        expect(h).toContain('Delete');
        const c = html({saved, confirming: 'Hintertux'});
        expect(c).toContain('Delete Hintertux?');
        expect(c).toContain('Yes');
        expect(c).toContain('No');
    });
    it('shows the storage used and the install button', () => {
        const h = html({usage: 41.6e6, canInstall: true});
        expect(h).toContain('Using 42 MB on this phone');
        expect(h).toContain('Install app');
    });
    it('renders Hungarian', () => {
        expect(html({}, true)).toContain('Mentés offline · 23 MB');
    });
});
