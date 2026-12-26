import {describe, expect, it} from 'vitest'
import {parsePastedLink} from './links'
import {sharedUrl} from './share'

const ID = 'AAAAAAAAAAAAAAAAAAAAAA';

describe('parsePastedLink', () => {
    it('reads an invite from a full link, trimmed', () => {
        expect(parsePastedLink(`  https://siterkep.hu/?group=${ID}#14/47.2/12.69 `)).toEqual({kind: 'invite', group: ID});
    });
    it('reads an invite without a scheme or on another origin', () => {
        expect(parsePastedLink(`siterkep.hu/?group=${ID}`)).toEqual({kind: 'invite', group: ID});
        expect(parsePastedLink(`http://localhost:5173/skimap/?group=${ID}`)).toEqual({kind: 'invite', group: ID});
    });
    it('reads a bare query', () => {
        expect(parsePastedLink(`?group=${ID}`)).toEqual({kind: 'invite', group: ID});
    });
    it('round-trips a pin link and a route link', () => {
        const pin = {kind: 'pin' as const, at: [47.2, 12.69] as [number, number], label: 'Hütte', time: '12:30'};
        expect(parsePastedLink(sharedUrl('https://siterkep.hu/', pin, '#15/47.20000/12.69000'))).toEqual({kind: 'shared', link: pin});
        const route = {kind: 'route' as const, from: [47.2, 12.69] as [number, number], to: [47.21, 12.7] as [number, number], mode: 'fastest' as const, noLifts: true};
        expect(parsePastedLink(sharedUrl('https://siterkep.hu/', route, ''))).toEqual({kind: 'shared', link: route});
    });
    it('reads a view hash', () => {
        expect(parsePastedLink('#15/47.20500/12.69000')).toEqual({kind: 'view', hash: '#15/47.20500/12.69000'});
        expect(parsePastedLink('https://siterkep.hu/#14/47.2/12.69/heat')).toEqual({kind: 'view', hash: '#14/47.2/12.69/heat'});
    });
    it('reads the address of a ski area\'s page', () => {
        expect(parsePastedLink('Nézd: https://siterkep.hu/?terep=hochkar')).toEqual({kind: 'resort', slug: 'hochkar'});
        expect(parsePastedLink('Nézd: siterkep.hu/t/hochkar.')).toEqual({kind: 'resort', slug: 'hochkar'});
    });
    it('prefers an invite over a hash', () => {
        expect(parsePastedLink(`https://siterkep.hu/?group=${ID}#14/47.2/12.69`)?.kind).toBe('invite');
    });
    it('is null for anything else', () => {
        expect(parsePastedLink('hello')).toBeNull();
        expect(parsePastedLink('')).toBeNull();
        expect(parsePastedLink('   ')).toBeNull();
        expect(parsePastedLink('https://example.com/')).toBeNull();
        expect(parsePastedLink('?group=short')).toBeNull();
        expect(parsePastedLink('javascript:alert(1)#15/47/12')).toBeNull();
    });
    it.each([
        ['Hungarian', 'Csatlakozz a csoportomhoz a siterkep.hu-n'],
        ['English', 'Join my group on siterkep.hu'],
    ])('finds the link in a whole shared invite message (%s)', (_l, text) => {
        const url = `https://siterkep.hu/?group=${ID}#15/47.2/12.69`;
        expect(parsePastedLink(`${text} ${url}`)).toEqual({kind: 'invite', group: ID});
        expect(parsePastedLink(`${text}\n${url}`)).toEqual({kind: 'invite', group: ID});
        expect(parsePastedLink(`${text}\n${url}\n`)).toEqual({kind: 'invite', group: ID});
    });
    it('finds a scheme-less siterkep.hu link in a message and a shared pin after text', () => {
        expect(parsePastedLink(`Join my group on siterkep.hu/?group=${ID} ok?`)).toEqual({kind: 'invite', group: ID});
        const pin = {kind: 'pin' as const, at: [47.2, 12.69] as [number, number], label: 'Hütte', time: '12:30'};
        expect(parsePastedLink(`Meet here at 14:30 \u2014 siterkep.hu ${sharedUrl('https://siterkep.hu/', pin, '')}`)).toEqual({kind: 'shared', link: pin});
    });
    it('still refuses a message without a link', () => {
        expect(parsePastedLink('Join my group on siterkep.hu')).toBeNull();
        expect(parsePastedLink('see you at the lift javascript:alert(1)')).toBeNull();
    });
});
