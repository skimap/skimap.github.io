// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {STRINGS} from '../i18n'
import {readProjectFile} from '../testSupport'
import ContactSheet, {CONTACT_EMAIL, contactHref, spotUrl} from './ContactSheet'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('contactHref', () => {
    const body = (lang: 'hu' | 'en') => new URLSearchParams(contactHref(lang, 'https://siterkep.hu/#14/47.37500/12.64000', 'abc1234 2026-12-26').split('?')[1]).get('body');
    it('writes to the site, with the map spot and the version under an empty start', () => {
        expect(contactHref('en', 'x', 'y')).toMatch(/^mailto:info@siterkep\.hu\?subject=siterkep\.hu&body=%0D%0A%0D%0A---/);
        expect(body('en')).toBe('\r\n\r\n---\r\nMap spot: https://siterkep.hu/#14/47.37500/12.64000\r\nApp version: abc1234 2026-12-26');
        expect(body('hu')).toContain(STRINGS.hu['contact.spot']);
    });
    it('keeps the # and the spaces of its parts inside the body', () => {
        expect(contactHref('en', 'https://siterkep.hu/#14/47/12', 'a b')).not.toMatch(/[# ]/);
    });
});

describe('spotUrl', () => {
    const at = (hash: string) => spotUrl({origin: 'https://siterkep.hu', pathname: '/', hash});
    it('is the view alone', () => {
        expect(at('#14/47.37500/12.64000/sun')).toBe('https://siterkep.hu/#14/47.37500/12.64000/sun');
        expect(at('')).toBe('https://siterkep.hu/');
    });
    it('leaves out anything else after the #, such as a group invite', () => {
        expect(at('#g=secret')).toBe('https://siterkep.hu/');
    });
});

describe('ContactSheet', () => {
    it('names the address that the privacy notice names', () => {
        expect(readProjectFile('public/adatvedelem/index.html')).toContain(`mailto:${CONTACT_EMAIL}`);
    });
    it('copies the address and says so', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {clipboard: {writeText}}));
        render(<ContactSheet open onClose={() => {}}/>);
        fireEvent.click(screen.getByTestId('contact-copy'));
        expect(await screen.findByText(/^(Másolva|Copied)$/)).toBeTruthy();
        expect(writeText).toHaveBeenCalledWith(CONTACT_EMAIL);
    });
    it('says what to do when the address cannot be copied', async () => {
        vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {clipboard: {writeText: () => Promise.reject()}}));
        render(<ContactSheet open onClose={() => {}}/>);
        fireEvent.click(screen.getByTestId('contact-copy'));
        expect(await screen.findByText(new RegExp(`${STRINGS.hu['contact.copyFailed']}|${STRINGS.en['contact.copyFailed']}`.replace(/\./g, '\\.')))).toBeTruthy();
    });
});
