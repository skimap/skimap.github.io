import {describe, expect, it} from 'vitest'
import {isIos} from './install'

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1';
const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36';

describe('isIos', () => {
    it('is true on an iPhone, in Safari and in Chrome', () => {
        expect(isIos({userAgent: IPHONE_SAFARI, maxTouchPoints: 5})).toBe(true);
        expect(isIos({userAgent: IPHONE_CHROME, maxTouchPoints: 5})).toBe(true);
    });
    it('is true on an iPad, which says it is a Mac', () => expect(isIos({userAgent: MAC_SAFARI, maxTouchPoints: 5})).toBe(true));
    it('is false on a Mac', () => expect(isIos({userAgent: MAC_SAFARI, maxTouchPoints: 0})).toBe(false));
    it('is false for Chrome on Android', () => expect(isIos({userAgent: ANDROID_CHROME, maxTouchPoints: 5})).toBe(false));
});
