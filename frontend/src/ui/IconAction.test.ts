import {expect, it} from 'vitest'
import {actionName} from './IconAction'
import {STRINGS} from '../i18n'

it('names a button by its sentence, with the word that shows in it', () => {
    expect(actionName('Invite', 'Invite friends')).toBe('Invite friends');
    expect(actionName('Meghívás', 'Barátok meghívása')).toBe('Barátok meghívása');
    expect(actionName('Looking…', 'Looking for a place…')).toBe('Looking for a place…');
    expect(actionName('Here', 'Meet where I am')).toBe('Here: Meet where I am'); // "where" is another word
    expect(actionName('On map', 'Choose it on the map')).toBe('On map: Choose it on the map');
});
it('every word on an icon button comes with its sentence', () => {
    for (const lang of ['hu', 'en'] as const) {
        const texts = STRINGS[lang] as Record<string, string>;
        for (const k of Object.keys(texts).filter(k => /^(live|meet|split)\..*\.word$/.test(k))) expect(texts[k.slice(0, -5)], k).toBeTruthy();
    }
});
