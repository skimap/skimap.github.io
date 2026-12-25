// @vitest-environment jsdom
import {beforeEach, describe, expect, it} from 'vitest'
import {inertBehind, keepFocusIn} from './keepFocus'

const tick = () => new Promise(r => setTimeout(r, 0));
const $ = (s: string) => document.querySelector<HTMLElement>(s)!;

beforeEach(() => {
    document.body.innerHTML = '<div id="app"><div data-live="">said</div><nav><button id="menu"></button></nav><section id="sheet"><h2 tabindex="-1">Days</h2><button id="del">Delete</button><button id="other"></button></section></div>';
});

describe('keepFocusIn', () => {
    it('goes on to the question that took the place of the button', async () => {
        const stop = keepFocusIn($('#sheet'), () => $('h2'));
        $('#del').focus();
        const ask = document.createElement('p');
        ask.innerHTML = '<span data-focus tabindex="-1">Really?</span>';
        $('#del').replaceWith(ask);
        await tick();
        expect(document.activeElement).toBe($('[data-focus]'));
        stop();
    });
    it('goes to the heading when nothing is marked', async () => {
        keepFocusIn($('#sheet'), () => $('h2'));
        $('#del').focus();
        $('#del').remove();
        await tick();
        expect(document.activeElement).toBe($('h2'));
    });
    it('leaves focus alone that the person moved, or that was elsewhere', async () => {
        keepFocusIn($('#sheet'), () => $('h2'));
        $('#del').focus();
        $('#menu').focus();
        $('#del').remove();
        await tick();
        expect(document.activeElement).toBe($('#menu'));
        $('#menu').blur();
        $('#other').remove();
        await tick();
        expect(document.activeElement).toBe(document.body);
    });
});

describe('inertBehind', () => {
    it('takes the rest of the page out of reach and gives it back, but not the spoken messages', () => {
        const free = inertBehind($('#sheet'));
        expect($('nav').hasAttribute('inert')).toBe(true);
        expect($('[data-live]').hasAttribute('inert')).toBe(false);
        expect($('#sheet').hasAttribute('inert')).toBe(false);
        free();
        expect(document.querySelector('[inert]')).toBeNull();
    });
});
