import {parseInvite} from '../live/invite'
import {parseHash} from '../map/hash'
import {parseResortLink, parseResortPath} from '../resort/resorts'
import {parseShared, type SharedLink} from './share'

export type PastedLink =
    | {kind: 'invite'; group: string}
    | {kind: 'shared'; link: SharedLink}
    | {kind: 'resort'; slug: string}
    | {kind: 'view'; hash: string}

interface Parts {path: string; search: string; hash: string}

/** Splits pasted text into its path, query and hash: a full URL on any origin, one without a scheme, or a bare `?…` / `#…`. */
function split(text: string): Parts | null {
    if (text.startsWith('?') || text.startsWith('#')) {
        const h = text.indexOf('#');
        return h < 0 ? {path: '', search: text, hash: ''} : {path: '', search: text.slice(0, h), hash: text.slice(h)};
    }
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
    try {
        const u = new URL(withScheme);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
        return {path: u.pathname, search: u.search, hash: u.hash};
    } catch {
        return null;
    }
}

/** The first http(s) or siterkep.hu/… link inside a longer message, without trailing punctuation. */
function firstLink(text: string): Parts | null {
    const m = text.match(/https?:\/\/\S+/i) ?? text.match(/(?:^|\s)(siterkep\.hu\/\S*)/i);
    if (!m) return null;
    return split((m[1] ?? m[0]).replace(/[).,;!]+$/, ''));
}

/** What a pasted siterkep.hu link asks for: an invite, else a shared pin or route, else a ski area's page, else a map view. */
export function parsePastedLink(text: string): PastedLink | null {
    const whole = text.trim();
    // Pasted from a chat, the link comes with the message around it: take the first link in the text.
    const s = split(whole) ?? firstLink(whole);
    if (!s) return null;
    const group = parseInvite(s.search);
    if (group) return {kind: 'invite', group};
    const link = parseShared(s.search);
    if (link) return {kind: 'shared', link};
    const slug = parseResortLink(s.search) ?? parseResortPath(s.path);
    if (slug) return {kind: 'resort', slug};
    if (parseHash(s.hash)) return {kind: 'view', hash: s.hash};
    return null;
}
