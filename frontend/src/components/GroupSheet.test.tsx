import {describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import GroupSheet, {GroupBody, JoinAction, JoinBody, JoinCard, distanceText, ageText, groupShell, groupSheetSize, type GroupBodyProps} from './GroupSheet'
import {chromeLayout} from './chromeLayout'
import {LangProvider, STRINGS} from '../i18n'
import type {Meet, Member} from '../live/client'

const noop = () => {};
const mem = (id: string, name: string, over: Partial<Member> = {}): Member =>
    ({id, name, lat: 47, lon: 12, acc: 10, age: 0, eta: null, ...over});
const base: GroupBodyProps = {
    lang: 'en', status: 'idle', name: 'Ann', members: [], me: 'me', starting: false, error: null,
    onName: noop, onStart: noop, onInvite: noop, onStop: noop, onFly: noop,
};
const html = (over: Partial<GroupBodyProps> = {}) => renderToStaticMarkup(<GroupBody {...base} {...over}/>);

describe('GroupBody idle', () => {
    it('offers to start and says sharing pauses', () => {
        const h = html();
        expect(h).toContain('Share my location');
        expect(h).toContain('Sharing pauses when the screen is off.');
        expect(h).toContain('See your friends on the map while the app is open.');
        expect(h).toContain('maxLength="24"');
        expect(h).not.toContain('Stop sharing');
    });
    it('says why Start is disabled without a name, in both languages', () => {
        expect(html({name: ''})).toContain('Enter a name first');
        expect(html({name: '', lang: 'hu'})).toContain('Először adj meg egy nevet');
        expect(html({name: 'Ann'})).not.toContain('Enter a name first');
    });
    it('ties the reason to the disabled Start button', () => {
        const h = html({name: ''});
        expect(h).toMatch(/<button[^>]*aria-describedby="live-need-name"[^>]*>Share my location</);
        expect(h).toMatch(/<p[^>]*id="live-need-name"[^>]*>Enter a name first/);
        expect(html({name: 'Ann'})).not.toContain('aria-describedby');
    });
    it('shows a failure or an ended group as an alert', () => {
        expect(html({error: 'live.full'})).toContain('The group is full (30)');
        expect(html({status: 'ended'})).toContain('This group has ended');
        expect(html({status: 'full'})).toContain('The group is full (30)');
    });
    it('is in Hungarian', () => {
        const h = html({lang: 'hu'});
        expect(h).toContain('Helyzetem megosztása');
        expect(h).toContain('A megosztás szünetel, amikor a képernyő ki van kapcsolva.');
    });
});

describe('GroupBody paste invite', () => {
    it('offers to paste an invite only when starting a group', () => {
        expect(html()).not.toContain('Got an invite? Paste it');
        expect(html({onPasteInvite: noop})).toContain('Got an invite? Paste it');
        expect(html({onPasteInvite: noop, status: 'sharing'})).not.toContain('Got an invite? Paste it');
    });
});

describe('GroupBody without a position', () => {
    it('says the position is not being shared, in both languages, only when it is so', () => {
        expect(html({status: 'sharing', noPosition: true})).toContain("Your position isn&#x27;t being shared");
        expect(html({status: 'sharing', noPosition: true, lang: 'hu'})).toContain('A helyzeted nem kerül megosztásra');
        expect(html({status: 'sharing'})).not.toContain('being shared');
    });
});

describe('GroupBody sharing', () => {
    const members = [mem('x', 'Old', {age: 200}), mem('me', 'Ann'), mem('y', 'New', {age: 5})];
    it('lists me first with "you", then the others by age', () => {
        const h = html({status: 'sharing', members});
        const at = (s: string) => h.indexOf(s);
        expect(at('Ann')).toBeGreaterThan(-1);
        expect(at('Ann')).toBeLessThan(at('New'));
        expect(at('New')).toBeLessThan(at('Old'));
        expect(h).toContain('>you<');
        expect(h).toContain('Invite friends');
        expect(h).toContain('Stop sharing');
        expect(h).toContain('Sharing pauses when the screen is off.');
    });
    it('adds the seconds since the list arrived to every age', () => {
        const only = [mem('me', 'Ann'), mem('y', 'Bob', {age: 0})];
        expect(html({status: 'sharing', members: only})).toContain('now');
        expect(html({status: 'sharing', members: only, elapsed: 180})).toContain('3 min ago');
        expect(html({status: 'sharing', members: only, elapsed: 180, lang: 'hu'})).toContain('3 perce');
    });
    it('shows me before the first reply', () => {
        expect(html({status: 'sharing', members: []})).toContain('Ann');
    });
    it('shows ages and distances from me', () => {
        const near = [mem('me', 'Ann', {lat: 47, lon: 12}), mem('y', 'Bea', {lat: 47.0045, lon: 12, age: 190})];
        const h = html({status: 'sharing', members: near});
        expect(h).toContain('3 min ago');
        expect(h).toMatch(/50\d m/);
    });
    it('omits the distance when either side has no position', () => {
        const h = html({status: 'sharing', members: [mem('me', 'Ann', {lat: null, lon: null}), mem('y', 'Bea')]});
        expect(h).not.toMatch(/\d (km|m)</);
    });
    it('escapes a hostile name', () => {
        const name = '<img src=x onerror=alert(1)>';
        const h = html({status: 'sharing', members: [mem('me', 'Ann'), mem('y', name)]});
        expect(h).not.toContain('<img');
        expect(h).toContain('&lt;img src=x onerror=alert(1)&gt;');
    });
    it('lists two members with the same name twice', () => {
        const h = html({status: 'sharing', members: [mem('me', 'Ann'), mem('a', 'Zoli'), mem('b', 'Zoli')]});
        expect(h.match(/Zoli/g)).toHaveLength(2);
    });
    it('makes rows with a position tappable and others plain', () => {
        const h = html({status: 'sharing', members: [mem('me', 'Ann'), mem('a', 'Nopos', {lat: null, lon: null})]});
        expect(h.match(/<button/g)!.length).toBe(1 + 2); // invite, stop, my row
    });
    it('is in Hungarian', () => {
        const h = html({lang: 'hu', status: 'sharing', members: [mem('me', 'Ann'), mem('a', 'Bea', {age: 190})]});
        expect(h).toContain('Barátok meghívása');
        expect(h).toContain('>te<');
        expect(h).toContain('3 perce');
        expect(h).toContain('Megosztás leállítása');
    });
});

describe('formatters', () => {
    it('writes ages', () => {
        const t = (k: keyof typeof STRINGS.en) => STRINGS.en[k];
        expect(ageText(0, t)).toBe('now');
        expect(ageText(59, t)).toBe('now');
        expect(ageText(60, t)).toBe('1 min ago');
        expect(ageText(190, t)).toBe('3 min ago');
    });
    it('writes distances in m under a kilometre and km above', () => {
        expect(distanceText(48.6, 'en')).toBe('49 m');
        expect(distanceText(1234, 'en')).toBe('1.2 km');
        expect(distanceText(1234, 'hu')).toBe('1,2 km');
    });
});

describe('JoinBody', () => {
    it('asks for a name with a limit of 24 and leaves Join to the pinned footer', () => {
        const h = renderToStaticMarkup(<JoinBody lang="en" name="Ann" onName={noop}/>);
        expect(h).toContain('maxLength="24"');
        expect(h).not.toContain('>Join and share my location<');
        expect(h).not.toContain('Not now');
    });
    it('says a name is needed, and ties Join to that hint', () => {
        const h = renderToStaticMarkup(<JoinBody lang="en" name="  " onName={noop}/>);
        expect(h).toContain('Enter a name first');
        expect(h).toMatch(/<p[^>]*id="join-need-name"/);
        const a = renderToStaticMarkup(<JoinAction lang="en" name="  " onJoin={noop}/>);
        expect(a).toMatch(/<button[^>]*disabled[^>]*>Join and share my location</);
        expect(a).toMatch(/<button[^>]*aria-describedby="join-need-name"[^>]*>Join and share my location</);
    });
    it('enables Join once there is a name', () => {
        const a = renderToStaticMarkup(<JoinAction lang="en" name="Ann" onJoin={noop}/>);
        expect(a).not.toMatch(/<button[^>]*\sdisabled=""/);
        expect(a).toContain('>Join and share my location<');
    });
});

describe('what joining means', () => {
    it('says that everyone sees where you are, and links the privacy notice', () => {
        const h = renderToStaticMarkup(<JoinBody lang="en" name="Ann" onName={noop}/>);
        expect(h).toContain('Everyone in the group sees where you are.');
        expect(h).toContain('href="adatvedelem/"');
    });
    it('does not take a name of invisible characters only', () => {
        expect(renderToStaticMarkup(<JoinAction lang="en" name={'\u202e\u200b '} onJoin={noop}/>)).toMatch(/<button[^>]*disabled/);
    });
    it('asks to go on, not to join, for the group of the last visit', () => {
        vi.stubGlobal('navigator', {language: 'en'});
        try {
            const h = renderToStaticMarkup(<LangProvider><JoinCard open resuming name="Ann" onName={noop} onJoin={noop} onCancel={noop}/></LangProvider>);
            expect(h).toContain('Go on sharing your location with your group?');
            expect(h).toContain('>Go on<');
        } finally { vi.unstubAllGlobals(); }
    });
});

describe('JoinCard', () => {
    it('pins Join in the footer and cancels with Not now', () => {
        vi.stubGlobal('navigator', {language: 'en'});
        try {
            const h = renderToStaticMarkup(<LangProvider><JoinCard open name="Ann" onName={noop} onJoin={noop} onCancel={noop}/></LangProvider>);
            expect(h).toContain('>Not now<');
            expect(h.indexOf('>Join and share my location<')).toBeGreaterThan(h.indexOf('border-separator'));
            expect(h.indexOf('>Join and share my location<')).toBeGreaterThan(h.indexOf('maxLength="24"'));
        } finally { vi.unstubAllGlobals(); }
    });
});

describe('GroupBody with a meeting point', () => {
    const meet: Meet = {lat: 47, lon: 12, label: 'Gipfelbahn top', mode: 'fastest', noLifts: false, by: 'bob', age: 0};
    const far = {lat: 47.01};
    const members = [
        mem('me', 'Ann', {...far, eta: 120}),
        mem('dee', 'Dee', {eta: 0}),
        mem('cy', 'Cy', {...far, eta: 300}),
        mem('bob', 'Bob', {...far, eta: 540}),
    ];
    const sharing = {status: 'sharing' as const, members, meet};

    it('orders the others latest first and shows ETAs in place of distances', () => {
        const h = html(sharing);
        expect(h.indexOf('>Bob<')).toBeLessThan(h.indexOf('>Cy<'));
        expect(h.indexOf('>Cy<')).toBeLessThan(h.indexOf('>Dee<'));
        expect(h).toContain('9 min');
        expect(h).toContain('5 min');
        expect(h).toContain('there ✓');
        expect(h).toContain('2 min');
        expect(h).not.toMatch(/\d km|\d m</);
    });
    it('puts the card above the invite button', () => {
        const h = html({...sharing, onRouteMeetMe: noop, onClearMeet: noop});
        expect(h).toContain('Gipfelbahn top');
        expect(h).toContain('Set by Bob');
        expect(h).toContain('Everyone there in ~9 min');
        expect(h.indexOf('Gipfelbahn top')).toBeLessThan(h.indexOf('Invite'));
        expect(h).toContain('Route me there');
    });
    it('leaves out Route me there without a handler', () => {
        expect(html(sharing)).not.toContain('Route me there');
    });
    it('escapes hostile names in the list and the card', () => {
        const h = html({...sharing, members: [...members.slice(0, 3), mem('bob', '<img src=x>', {...far, eta: 540})]});
        expect(h).toContain('&lt;img');
        expect(h).not.toContain('<img');
    });
    it('changes nothing without a meeting point', () => {
        const h = html({status: 'sharing', members: [mem('me', 'Ann'), mem('x', 'Xi', {age: 120, lat: 47.01})]});
        expect(h).toContain('km');
        expect(h).not.toContain('Set by');
    });
});

describe('GroupSheet on a laptop', () => {
    const anchor = {left: 900, top: 8, right: 960, bottom: 44, width: 60, height: 36} as DOMRect;
    const sheet = (over: Partial<Parameters<typeof GroupSheet>[0]> = {}) => {
        vi.stubGlobal('navigator', {language: 'en'});
        try {
            return renderToStaticMarkup(<LangProvider><GroupSheet open onClose={noop} status="idle" sessionName="Ann" members={[]} me="me" count={0}
                onStart={async () => null} onInvite={noop} onStop={noop} onFly={noop} onPasteInvite={noop} onOpenLink={noop}
                wide anchor={anchor} rightWidth={420} onMeetHere={noop} {...over}/></LangProvider>);
        } finally { vi.unstubAllGlobals(); }
    };
    it('not sharing: a popover with name, Share my location, or, paste an invite and Join', () => {
        const h = sheet();
        expect(h).toContain('role="dialog"');
        expect(h).not.toContain('<aside');
        expect(h).toContain('Your name');
        expect(h).toContain('Share my location');
        expect(h).toContain('>or<');
        expect(h).toContain('Got an invite? Paste it');
        expect(h).toContain('>Join<');
        expect(h.indexOf('Share my location')).toBeLessThan(h.indexOf('>or<'));
        expect(h.indexOf('>or<')).toBeLessThan(h.indexOf('>Join<'));
    });
    it('sharing: a right panel titled Sharing with N with card, members, Meet here, Invite and Stop', () => {
        const meet: Meet = {lat: 47, lon: 12, label: 'Top', mode: 'fastest', noLifts: false, by: 'me', age: 0};
        const h = sheet({status: 'sharing', count: 3, members: [mem('me', 'Ann'), mem('b', 'Bea')], meet, onRouteMeetMe: noop, onClearMeet: noop});
        expect(h).toContain('<aside');
        expect(h).toContain('Sharing with 3');
        expect(h).toContain('Route me there');
        expect(h).toContain('Bea');
        expect(h).toContain('Meet where I am');
        expect(h).toContain('Invite friends');
        expect(h).toContain('Stop sharing');
        expect(h).toContain('width:420px');
        expect(h).not.toContain('>or<');
    });
    it('sharing without a position offers no Meet where I am', () => {
        expect(sheet({status: 'sharing', count: 1, onMeetHere: undefined})).not.toContain('Meet where I am');
    });
    it('sharing: a meeting point can be chosen on the map, before the one where I am', () => {
        const h = sheet({status: 'sharing', count: 2, onMeetOnMap: noop});
        expect(h).toContain('Choose a meeting point on the map');
        expect(h.indexOf('Choose a meeting point on the map')).toBeLessThan(h.indexOf('Meet where I am'));
        expect(sheet({status: 'sharing', count: 2, onMeetOnMap: undefined})).not.toContain('on the map');
    });
    it('before sharing it says that a meeting point comes with it', () => {
        expect(sheet({status: 'idle', count: 0})).toContain('Once you share, you can set a meeting point on the map.');
    });
});

describe('the group window changes shell, not window, when sharing starts', () => {
    it('picks popover, panel or sheet', () => {
        expect(groupShell(true, false)).toBe('popover');
        expect(groupShell(true, true)).toBe('panel');
        expect(groupShell(false, false)).toBe('sheet');
        expect(groupShell(false, true)).toBe('sheet');
    });
    it('chromeLayout keeps group on top: popover becomes the right panel', () => {
        const before = chromeLayout({wide: true, top: 'group', route: 'none', sharing: false});
        const after = chromeLayout({wide: true, top: 'group', route: 'none', sharing: true});
        expect([before.popover, before.rightPanel]).toEqual(['group', null]);
        expect([after.popover, after.rightPanel]).toEqual([null, 'group']);
        expect(after.toolbarOffset).toBeGreaterThan(0);
    });
    it('phone: half-height card while not sharing, resizable while sharing', () => {
        expect(groupSheetSize(false)).toBe('card');
        expect(groupSheetSize(true)).toBe('resizable');
    });
});

describe('where shall we meet', () => {
    it('is offered while sharing with somebody who can be seen, first of the ways to meet', () => {
        const h = html({status: 'sharing', lang: 'hu', onSuggestMeet: noop, onMeetOnMap: noop});
        expect(h).toContain('aria-label="Javaslat: Hol találkozzunk?"');
        expect(h.indexOf('Hol találkozzunk?')).toBeLessThan(h.indexOf(STRINGS.hu['meet.onMap']));
        expect(html({status: 'sharing', onMeetOnMap: noop})).not.toContain('Where shall we meet?');
    });
    it('says that it is looking', () => {
        expect(html({status: 'sharing', onSuggestMeet: noop, suggesting: true})).toMatch(/<button[^>]*aria-label="Looking for a place…"[^>]*disabled/);
    });
});

describe('the actions while sharing', () => {
    const two = [mem('me', 'Ann'), mem('b', 'Bea')];
    const all = {status: 'sharing' as const, members: two, onSuggestMeet: noop, onMeetOnMap: noop, onMeetHere: noop};
    it('are icons with one word, named by the whole sentence', () => {
        const h = html(all);
        for (const [word, name] of [['Suggest', 'Suggest: Where shall we meet?'], ['On map', 'On map: Choose a meeting point on the map'], ['Here', 'Here: Meet where I am'], ['Invite', 'Invite friends'], ['Stop', 'Stop sharing']]) {
            expect(h).toMatch(new RegExp(`<button[^>]*aria-label="${name.replace('?', '\\?')}"[^>]*><svg.*?</svg><span[^>]*>${word}</span>`));
        }
    });
    it('are in Hungarian', () => {
        const h = html({...all, lang: 'hu'});
        for (const word of ['Javaslat', 'Térképen', 'Itt', 'Meghívás', 'Leállítás']) expect(h).toContain(`>${word}</span>`);
    });
    it('say over the tiles whether they set or move the meeting point, and nothing without tiles', () => {
        const meet: Meet = {lat: 47, lon: 12, label: 'Top', mode: 'fastest', noLifts: false, by: 'me', age: 0};
        expect(html(all)).toContain('>Meeting point</h3>');
        expect(html({...all, meet})).toContain('>Move the meeting point</h3>');
        expect(html({status: 'sharing', members: two})).not.toContain('<h3');
    });
    it('offer to split up beside the other ways to meet, only where that can be done', () => {
        expect(html({...all, onSplit: noop})).toMatch(/<button[^>]*aria-label="Split up and meet again"[^>]*><svg.*?<\/svg><span[^>]*>Split up<\/span>/);
        expect(html(all)).not.toContain('Split up');
        expect(html({...all, onSplit: noop, lang: 'hu'})).toContain('>Szétválás</span>');
    });
    it('show who took which way in the place of the plain meeting point', () => {
        const meet: Meet = {lat: 47, lon: 12, label: 'Top', mode: 'red', noLifts: false, by: 'me', age: 0, split: {id: 's', via: []}};
        const split = {groups: [{way: 'hard' as const, mine: false, names: ['Bea'], at: null, there: true}], waiting: [], old: [], last: null, allThere: false};
        const h = html({...all, meet, split, onRouteMeetMe: noop, onChooseWay: noop});
        expect(h).toContain('data-testid="split-hard"');
        expect(h).toContain('Choose a way');
        expect(h).not.toContain('Route me there');
    });
    it('put Invite forward while nobody else shares', () => {
        const invite = (members: Member[]) => html({status: 'sharing', members}).match(/<button[^>]*aria-label="Invite friends"[^>]*>/)![0];
        expect(invite([mem('me', 'Ann')])).toContain('bg-accent ');
        expect(invite(two)).not.toContain('bg-accent ');
    });
});
