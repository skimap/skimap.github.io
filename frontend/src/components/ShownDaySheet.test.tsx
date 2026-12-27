import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import type {DayNumbers} from '../day/dayPicture'
import {LangProvider} from '../i18n'
import ShownDaySheet from './ShownDaySheet'

const day = {id: 'a', added: '2026-12-20', date: '2026-02-14', resort: 'Kaprun', km: 23.2}
const numbers = {descents: 11, totalDrop: 5669, steepest: 45}
const show = (n: DayNumbers | null, o = {}) => {
    vi.stubGlobal('navigator', {language: 'en'});
    return renderToStaticMarkup(<LangProvider><ShownDaySheet day={{...day, ...o}} numbers={n} open onClose={() => {}} onShare={() => {}} busy={false}/></LangProvider>);
};
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
afterEach(() => vi.unstubAllGlobals());

describe('ShownDaySheet', () => {
    it('has the resort, the date, the four numbers and the share button', () => {
        const h = show(numbers);
        expect(text(h)).toMatch(/Kaprun 14 February 2026 .*Descents 11 Vertical skied 5,669 m Distance skied 23.2 km Steepest 200 m 45 % Share picture/);
        expect(h).not.toContain('disabled=""');
    });
    it('waits for the track with dashes and no picture', () => {
        const h = show(null);
        expect(text(h)).toContain('Descents – Vertical skied –');
        expect(h).toMatch(/disabled=""[^>]*>Share picture/);
    });
    it('says when only the day of adding is known', () => {
        expect(text(show(numbers, {date: null, resort: null}))).toContain('Your ski day Added 20 December 2026');
    });
});
