import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {OfflineBody, type OfflineBodyProps, savedView, settleSave} from './OfflineSheet'
import type {AreaRecord} from '../offline/store'

const noop = () => {};
const BASE: OfflineBodyProps = {
    available: true, offline: false, lang: 'en',
    area: {name: 'Hochkönig', bytes: 23e6, state: 'new', updateBytes: 0},
    running: null, failure: null, saved: [], confirming: null, usage: null, iosGuide: false, canInstall: false,
    onSave: noop, onCancel: noop, onDelete: noop, onConfirm: noop, onInstall: noop,
};
const html = (p: Partial<OfflineBodyProps>, hu = false) =>
    renderToStaticMarkup(<OfflineBody {...BASE} {...p} lang={hu ? 'hu' : 'en'}/>);

describe('OfflineBody', () => {
    it('offers to save an area that is not saved', () => {
        const h = html({});
        expect(h).toContain('Hochkönig');
        expect(h).toContain('Save for offline use · 23 MB');
    });
    it('keeps the size on one line beside a long name', () => {
        expect(html({})).toMatch(/<span class="[^"]*shrink-0[^"]*">23 MB<\/span>/);
    });
    it('shows the progress and Cancel while saving', () => {
        const h = html({running: {name: 'Hochkönig', value: 0.41}});
        expect(h).toContain('Saving… 41%');
        expect(h).toContain('Cancel');
        expect(h).not.toContain('Save for offline use');
    });
    it('offers the update of an outdated area', () => {
        const h = html({area: {name: 'Hochkönig', bytes: 23e6, state: 'outdated', updateBytes: 4e6}});
        expect(h).toContain('Update (4 MB)');
    });
    it('says an up to date area is saved', () => {
        const h = html({area: {name: 'Hochkönig', bytes: 23e6, state: 'current', updateBytes: 0}});
        expect(h).toContain('Saved ✓');
        expect(h).not.toContain('Save for offline use');
    });
    it('offers to resume a partial download', () => {
        expect(html({area: {name: 'Hochkönig', bytes: 23e6, state: 'partial', updateBytes: 0}})).toContain('Resume download');
    });
    it('disables saving offline and says why', () => {
        const h = html({offline: true});
        expect(h).toContain('Connect to the internet to save');
        expect(h).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*Save for offline use/);
    });
    it('shows only the unavailable text and the install section without a store', () => {
        const h = html({available: false, iosGuide: true, usage: 5e6});
        expect(h).toContain('Saving maps is not available in this browser');
        expect(h).toContain('Install on iPhone or iPad');
        expect(h).not.toContain('Saved areas');
        expect(h).not.toContain('Using');
        expect(h).not.toContain('Hochkönig');
    });
    it('asks to zoom in when there is no area', () => {
        expect(html({area: null})).toContain('Zoom in on a ski area to save it');
    });
    it('shows the result messages', () => {
        expect(html({failure: {name: 'Hochkönig', failure: {status: 'full'}}})).toContain('Phone storage full');
        expect(html({failure: {name: 'Hochkönig', failure: {status: 'no-space', needBytes: 80e6}}})).toContain('Not enough space: 80 MB needed');
        expect(html({failure: {name: 'Hochkönig', failure: {status: 'error', error: new Error('x')}}})).toContain('Download failed. Try again.');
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
        expect(html({}, true)).toContain('Mentés offline használatra · 23 MB');
    });
});

describe('saves of other areas', () => {
    const saved = [{name: 'Hintertux', bytes: 5e6, savedAt: Date.UTC(2026, 11, 7, 12), updateBytes: 3e6}];
    it('shows progress and Cancel on the saved row that runs, and not on the area in view', () => {
        const h = html({saved, running: {name: 'Hintertux', value: 0.5}});
        expect(h).toContain('Saving… 50%');
        expect(h.match(/Cancel/g)).toHaveLength(1);
        expect(h).not.toContain('Update (3 MB)');
    });
    it('disables the other save buttons while one runs', () => {
        const h = html({saved, running: {name: 'Hintertux', value: 0.5}});
        expect(h).toMatch(/<button[^>]*disabled=""[^>]*>Save for offline use/);
    });
    it('shows the failure on the saved row it belongs to', () => {
        const h = html({saved, failure: {name: 'Hintertux', failure: {status: 'full'}}});
        expect(h).toContain('Phone storage full');
    });
});

describe('settleSave', () => {
    it('passes a result through', async () => expect(await settleSave(async () => ({status: 'done'}))).toEqual({status: 'done'}));
    it('turns a rejection into an error result', async () => {
        const err = new Error('boom');
        expect(await settleSave(async () => { throw err; })).toEqual({status: 'error', error: err});
    });
});

describe('loading', () => {
    it('shows nothing until the store and index are ready', () => {
        const h = html({loading: true, available: false});
        expect(h).toBe('');
    });
    it('asks to zoom in when the index is missing but the store works', () => {
        const h = html({area: null});
        expect(h).toContain('Zoom in on a ski area to save it');
        expect(h).not.toContain('not available');
    });
});

describe('the running area is in view and in the saved list', () => {
    const saved = [{name: 'Hochkönig', bytes: 2e6, savedAt: Date.UTC(2026, 11, 7, 12), updateBytes: 0}];
    it('shows one progress line and one Cancel, and Delete is disabled', () => {
        const h = html({saved, running: {name: 'Hochkönig', value: 0.3}});
        expect(h.match(/Saving… 30%/g)).toHaveLength(1);
        expect(h.match(/Cancel/g)).toHaveLength(1);
        expect(h).toMatch(/<button[^>]*disabled=""[^>]*>Delete/);
    });
    it('shows a failure once', () => {
        const h = html({saved, failure: {name: 'Hochkönig', failure: {status: 'full'}}});
        expect(h.match(/Phone storage full/g)).toHaveLength(1);
    });
});

describe('delete confirm while saving', () => {
    it('disables Yes on the row whose save runs', () => {
        const saved = [{name: 'Hochkönig', bytes: 2e6, savedAt: Date.UTC(2026, 11, 7, 12), updateBytes: 0}];
        const h = html({saved, confirming: 'Hochkönig', running: {name: 'Hochkönig', value: 0.3}});
        expect(h).toMatch(/<button[^>]*disabled=""[^>]*>Yes/);
    });
});

describe('OfflineBody: the area is not listed twice', () => {
    const saved = [{name: 'Hochkönig', bytes: 23e6, savedAt: 0, updateBytes: 0}];
    it('hides the This area heading while the area is in the saved list', () => {
        const h = html({saved, area: {name: 'Hochkönig', bytes: 23e6, state: 'current', updateBytes: 0}});
        expect(h).not.toContain('This area');
        expect(h).toContain('Saved areas');
    });
    it('keeps the block for a listed partial download, so Resume works', () => {
        const h = html({saved, area: {name: 'Hochkönig', bytes: 23e6, state: 'partial', updateBytes: 0}});
        expect(h).toContain('This area');
        expect(h).toContain('Resume download');
    });
    it('shows it when the area is not saved', () => {
        expect(html({saved: [{...saved[0], name: 'Other'}]})).toContain('This area');
        expect(html({})).toContain('This area');
    });
});

describe('areas of all of Europe', () => {
    const saved = [{name: 'abc123', title: 'Twin', bytes: 2e6, savedAt: 0, updateBytes: 0}];
    it('shows the title, not the record key', () => {
        const h = html({saved, confirming: 'abc123', area: {name: 'def', title: 'Are', bytes: 2e6, state: 'new', updateBytes: 0}});
        expect(h).toContain('>Twin<');
        expect(h).toContain('Delete Twin?');
        expect(h).toContain('>Are<');
        expect(h).not.toContain('abc123');
        expect(h).not.toContain('>def<');
    });
    it('names an unnamed area in the language of the app', () => {
        const area = {name: 'def', title: '', bytes: 2e6, state: 'new' as const, updateBytes: 0};
        expect(html({area})).toContain('Unnamed ski area');
        expect(html({area: null, saved: [{...saved[0], title: ''}]}, true)).toContain('Névtelen síterep');
    });
    it('says when there is no sun data', () => {
        const area = {name: 'def', bytes: 2e6, state: 'new' as const, updateBytes: 0};
        expect(html({area: {...area, noSun: true}})).toContain('Sun data is not ready for this area yet. It comes with a later update.');
        expect(html({area: {...area, noSun: true}}, true)).toContain('Ehhez a területhez még nincs napadat.');
        expect(html({area})).not.toContain('Sun data');
    });
});

describe('a saved area without sun data', () => {
    const row = {name: 'def', title: 'Are', bytes: 2e6, savedAt: 0, updateBytes: 0};
    it('says so in its row', () => {
        expect(html({area: null, saved: [{...row, noSun: true}]})).toContain('Sun data is not ready for this area yet.');
        expect(html({area: null, saved: [{...row, noSun: true}]}, true)).toContain('Ehhez a területhez még nincs napadat.');
        expect(html({area: null, saved: [row]})).not.toContain('Sun data');
    });
    it('is what a record with sun: false means, not an earlier record without the field', () => {
        const rec = {name: 'a', bytes: 1, savedAt: 0} as AreaRecord;
        expect(savedView({...rec, sun: false}, 0).noSun).toBe(true);
        expect(savedView({...rec, sun: true}, 0).noSun).toBe(false);
        expect(savedView(rec, 0).noSun).toBe(false);
    });
});

describe('the row of an unfinished save', () => {
    const rec = {name: 'def', title: 'Are', bytes: 0, savedAt: 0, complete: false} as AreaRecord;
    const row = (r: AreaRecord, updateBytes = 0, hu = false) => html({area: null, saved: [savedView(r, updateBytes)]}, hu);
    it('says so and offers to resume, not to update', () => {
        const h = row({...rec, bytes: 2e6}, 4e6);
        expect(h).toContain('Unfinished download');
        expect(h).toContain('Resume download');
        expect(h).not.toContain('Update (');
        expect(row(rec, 0, true)).toContain('Félbemaradt letöltés');
        expect(row(rec, 0, true)).toContain('Letöltés folytatása');
    });
    it('shows no size when nothing is stored yet', () => {
        expect(row(rec)).not.toContain(' MB');
        expect(row({...rec, bytes: 2e6})).toContain('2 MB');
    });
    it('neither says so nor offers Resume while its save runs', () => {
        const h = html({area: null, saved: [savedView(rec, 0)], running: {name: 'def', value: 0.5}});
        expect(h).toContain('Saving… 50%');
        expect(h).not.toContain('Unfinished');
        expect(h).not.toContain('Resume');
    });
    it('offers no Resume when the index no longer has the area', () => {
        const h = html({area: null, saved: [savedView(rec, 0, false)]});
        expect(h).toContain('Unfinished download');
        expect(h).not.toContain('Resume');
        expect(h).toContain('Delete');
    });
    it('leaves Resume to This area when that is the area under the map', () => {
        const h = html({area: {name: 'def', title: 'Are', bytes: 2e6, state: 'partial', updateBytes: 0}, saved: [savedView(rec, 0)]});
        expect(h).toContain('Unfinished download');
        expect(h.match(/Resume download/g)).toHaveLength(1);
        expect(h.indexOf('Resume download')).toBeLessThan(h.indexOf('Saved areas'));
    });
    it('is not what a finished save looks like', () => {
        const h = row({...rec, complete: true, bytes: 2e6});
        expect(h).not.toContain('Unfinished');
        expect(h).not.toContain('Resume');
    });
});
