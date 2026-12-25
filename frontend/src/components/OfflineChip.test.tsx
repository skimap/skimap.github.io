import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import type {AreaRecord} from '../offline/store'
import OfflineChip, {offlineView} from './OfflineChip'

const rec = (more: Partial<AreaRecord>) => ({name: 'a', complete: true, bbox: [12, 47, 13, 48], ...more}) as AreaRecord;

describe('what the offline chip says about the place on the screen', () => {
    it('is saved inside a saved box, unsaved outside', () => {
        expect(offlineView([rec({})], 47.5, 12.5, 13)).toBe('saved');
        expect(offlineView([rec({})], 46, 12.5, 13)).toBe('unsaved');
        expect(offlineView([], 46, 12.5, 13)).toBe('unsaved');
        expect(offlineView([rec({complete: false})], 47.5, 12.5, 13)).toBe('unsaved');
    });
    it('claims nothing over whole countries, nor beside a save without a box', () => {
        expect(offlineView([], 46, 12.5, 6)).toBe('far');
        expect(offlineView([rec({bbox: undefined})], 46, 12.5, 13)).toBe('saved');
    });
    it('has a text for each', () => {
        const text = (view: 'saved' | 'unsaved' | 'far') => renderToStaticMarkup(<OfflineChip onClick={() => {}} view={view}/>);
        expect(text('saved')).toContain('mentett térkép');
        expect(text('unsaved')).toContain('nincs mentve');
        expect(text('far')).toContain('Nincs internet');
    });
});
