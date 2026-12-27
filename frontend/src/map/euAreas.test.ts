import {describe, expect, it, vi} from 'vitest'
import {createEuAreasLoader, EuArea, fold, loadEuAreas, matchOptions, searchOptions} from './euAreas'

const reply = (areas: unknown[]) => vi.fn(async () => ({ok: true, json: async () => ({areas})}) as unknown as Response)
const area = (id: string, name: string, country: string | null = 'AT', lat = 47, lon = 12): EuArea => ({id, name, lat, lon, country})

describe('loadEuAreas', () => {
    it('fetches once for two calls with the same url', async () => {
        const f = reply([{id: 'a', name: 'Alpe', lat: 1, lon: 2, country: 'AT'}]);
        const [x, y] = await Promise.all([loadEuAreas('u://once', f), loadEuAreas('u://once', f)]);
        expect(f).toHaveBeenCalledTimes(1);
        expect(x).toEqual(y);
        expect(x).toEqual([{id: 'a', name: 'Alpe', lat: 1, lon: 2, country: 'AT'}]);
    });
    it('retries after a failed fetch', async () => {
        const f = vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(reply([{id: 'a', name: 'A', lat: 1, lon: 2}]));
        await expect(loadEuAreas('u://retry', f)).rejects.toThrow('offline');
        expect(await loadEuAreas('u://retry', f)).toHaveLength(1);
        expect(f).toHaveBeenCalledTimes(2);
    });
    it('does not keep a non-ok answer', async () => {
        const f = vi.fn().mockResolvedValueOnce({ok: false, status: 404}).mockImplementation(reply([]));
        await expect(loadEuAreas('u://404', f)).rejects.toThrow();
        await loadEuAreas('u://404', f);
        expect(f).toHaveBeenCalledTimes(2);
    });
    it('drops rows without an id, a finite point or a name', async () => {
        const f = reply([
            {id: 'ok', name: 'Fine', lat: 1, lon: 2, country: 'DE'},
            {name: 'No id', lat: 1, lon: 2}, {id: 3, name: 'Numeric id', lat: 1, lon: 2},
            {id: 'nolat', name: 'X', lon: 2}, {id: 'nan', name: 'X', lat: NaN, lon: 2},
            {id: 'noname', lat: 1, lon: 2}, {id: 'empty', name: '  ', lat: 1, lon: 2}, null,
        ]);
        expect((await loadEuAreas('u://bad', f)).map(a => a.id)).toEqual(['ok']);
    });
    it('keeps an area without a name that says so, with its town, its address and its card', async () => {
        const row = {id: 'u', name: null, unnamed: true, near: 'Lipka', lat: 1, lon: 2, country: 'PL', slug: 'terep-lipka', card: 'abc'};
        expect(await loadEuAreas('u://unnamed', reply([row]))).toEqual([{...row, name: ''}]);
    });
    it('gives a null country when the row has none', async () => {
        expect((await loadEuAreas('u://cc', reply([{id: 'a', name: 'A', lat: 1, lon: 2}])))[0].country).toBeNull();
    });
});

describe('createEuAreasLoader', () => {
    it('does not fetch until asked, fetches once for two asks, and retries after a failure', async () => {
        const f = vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(reply([{id: 'a', name: 'A', lat: 1, lon: 2}]));
        const loader = createEuAreasLoader('u://lazy', f);
        expect(f).not.toHaveBeenCalled();
        expect(loader.areas()).toEqual([]);
        expect(await loader.ask()).toBeNull();           // failed: silent
        expect(await loader.ask()).toHaveLength(1);       // retried
        await loader.ask();
        expect(f).toHaveBeenCalledTimes(2);
        expect(loader.areas()).toHaveLength(1);
    });
    it('an ask without a url does nothing', async () => {
        const f = vi.fn();
        expect(await createEuAreasLoader(undefined, f).ask()).toBeNull();
        expect(f).not.toHaveBeenCalled();
    });
});

describe('a tracked area', () => {
    it('is read from areas.json, and only true counts', async () => {
        const f = reply([{id: 'a', name: 'Alpe', lat: 1, lon: 2, country: 'AT', tracked: true}, {id: 'b', name: 'Berg', lat: 1, lon: 2, country: 'AT', tracked: 1}]);
        expect((await loadEuAreas('u://tracked', f)).map(a => a.tracked)).toEqual([true, undefined]);
    });
    it('is read from `more` too, for the search only', async () => {
        const f = Object.assign(async () => new Response(JSON.stringify({areas: [{id: 'a', name: 'Alpe', lat: 1, lon: 2, country: 'AT'}],
            more: [{id: 'v', name: 'Val Gardena', lat: 46.55, lon: 11.7, tracked: true}]})), {}) as unknown as typeof fetch;
        const got = await loadEuAreas('u://more', f);
        expect(got.map(a => [a.name, a.more, a.tracked])).toEqual([['Alpe', undefined, undefined], ['Val Gardena', true, true]]);
        expect(matchOptions(searchOptions({}, got), '').map(o => o.label)).toEqual(['Val Gardena']);
    });
});

describe('searchOptions', () => {
    it('lists track resorts first, sorted, then European areas as eu:<id>', () => {
        const o = searchOptions({Zell: [1, 2], Ahorn: [3, 4]}, [area('x1', 'Hogfjall', 'SE', 61, 13)]);
        expect(o.map(x => x.value)).toEqual(['Ahorn', 'Zell', 'eu:x1']);
        expect(o[0]).toMatchObject({label: 'Ahorn', coords: [3, 4]});
        expect(o[2]).toMatchObject({id: 'x1', coords: [61, 13], label: 'Hogfjall'});
        expect(o[0].id).toBeUndefined();
    });
    it('adds the country only to duplicated names', () => {
        const o = searchOptions({}, [area('1', 'Alpe', 'AT'), area('2', 'Alpe', 'IT'), area('3', 'Unique', 'FR')]);
        expect(o.map(x => x.label)).toEqual(['Alpe (AT)', 'Alpe (IT)', 'Unique']);
    });
    it('suffixes a European name equal to a track resort, and keeps the track resort plain', () => {
        const o = searchOptions({Kaprun: [1, 2]}, [area('1', 'Kaprun', 'AT')]);
        expect(o.map(x => x.label)).toEqual(['Kaprun', 'Kaprun (AT)']);
    });
    it('does not suffix a duplicate without a country', () => {
        const o = searchOptions({}, [area('1', 'Alpe', null), area('2', 'Alpe', null)]);
        expect(o.map(x => x.label)).toEqual(['Alpe', 'Alpe']);
    });
    it('gives each option a folded key', () => {
        expect(searchOptions({'Zöldmező': [1, 2]}, [])[0].keys).toEqual(['zoldmezo']);
    });
});

describe('searchOptions: each resort once', () => {
    const kap = {Kaprun: [47.2, 12.69] as [number, number]};
    it('lists a recorded resort once, found by both names', () => {
        const o = searchOptions(kap, [area('k', 'Kitzsteinhorn', 'AT', 47.201, 12.691)]);
        expect(o).toHaveLength(1);
        expect(o[0]).toMatchObject({value: 'Kaprun', label: 'Kaprun', id: 'k', country: 'AT', recorded: true});
        expect(matchOptions(o, 'kitz')).toHaveLength(1);
        expect(matchOptions(o, 'kapr')).toHaveLength(1);
    });
    it('keeps a resort of the same name far away', () =>
        expect(searchOptions(kap, [area('x', 'Kaprun', 'PL', 50, 20)]).map(o => o.label)).toEqual(['Kaprun', 'Kaprun (PL)']));
    it('gives an area between two resorts to one of them', () => {
        const two = {A: [47.2, 12.69], B: [47.21, 12.69]} as Record<string, [number, number]>;
        const o = searchOptions(two, [area('m', 'Middle', 'AT', 47.202, 12.69)]);
        expect(o.map(x => [x.label, x.id])).toEqual([['A', 'm'], ['B', undefined]]);
    });
    it('without recorded resorts every area keeps its id', () =>   // the owner's sun list
        expect(searchOptions({}, [area('k', 'Kaprun', 'AT')])[0]).toMatchObject({value: 'eu:k', id: 'k'}));
    it('prefers the exact name up to 15 km away to a nearer area of another name, which stays in the list', () => {
        const o = searchOptions(kap, [area('n', 'Maiskogel', 'AT', 47.205, 12.69), area('k', 'Kaprun', 'AT', 47.25, 12.69)]);
        expect(o.map(x => [x.label, x.id])).toEqual([['Kaprun', 'k'], ['Maiskogel', 'n']]);
    });
    it('matches exact names for all resorts before nearness', () => {
        const two = {A: [47.2, 12.69], Berg: [47.21, 12.69]} as Record<string, [number, number]>;
        const o = searchOptions(two, [area('b', 'Berg', 'AT', 47.2, 12.69)]);
        expect(o.map(x => [x.label, x.id])).toEqual([['A', undefined], ['Berg', 'b']]);
    });
    it('of two areas with the exact name takes the nearer one, and tells the other apart by its country', () => {
        const o = searchOptions({Pleso: [49.12, 20.06]}, [area('far', 'Pleso', 'SK', 49.127, 20.06), area('near', 'Pleso', 'SK', 49.122, 20.06)]);
        expect(o.map(x => [x.label, x.id])).toEqual([['Pleso', 'near'], ['Pleso (SK)', 'far']]);
    });
    it('lists one without a name by what it is called, and never takes it for a recorded resort', () => {
        const bare: EuArea = {...area('u', '', 'PL', 47.3, 12.7), unnamed: true, near: 'Lipka'};
        const list = searchOptions({Kaprun: [47.3, 12.7]}, [bare], a => a.name || `Near ${a.near}`);
        expect(list.map(o => [o.label, o.id])).toEqual([['Kaprun', undefined], ['Near Lipka', 'u']]);
        expect(matchOptions(list, 'lipka').map(o => o.id)).toEqual(['u']);
    });
    it('leaves out a country that is not known', () =>
        expect(searchOptions(kap, [area('k', 'Kitzsteinhorn', null, 47.2, 12.69)])[0].country).toBeUndefined());
});

describe('matchOptions', () => {
    const opts = searchOptions({Kaprun: [1, 2], 'Zell am See': [3, 4]}, [area('1', 'Zöldmező'), area('2', 'Alpe Zell', 'AT'), area('3', 'Hogfjall', 'SE')]);
    it('shows only the track resorts for an empty query', () => {
        expect(matchOptions(opts, '').map(o => o.label)).toEqual(['Kaprun', 'Zell am See']);
        expect(matchOptions(opts, '   ').some(o => o.id)).toBe(false);
    });
    it('adds the tracked European areas to an empty query, in one alphabet, without a listed name twice', () => {
        const eu = [{...area('1', 'Arabba', 'IT'), tracked: true}, {...area('2', 'Kaprun', 'AT'), tracked: true}, area('3', 'Hogfjall', 'SE')];
        const all = searchOptions({Kaprun: [47, 12], 'Zell am See': [3, 4]}, eu);
        expect(matchOptions(all, '').map(o => o.label)).toEqual(['Arabba', 'Kaprun', 'Zell am See']);
        expect(matchOptions(all, 'kaprun').map(o => o.label)).toEqual(['Kaprun']);
    });
    it('does not list a resort again under the name OpenSkiData gives it', () => {
        const eu = [{...area('1', 'Stuhleck - Semmering', 'AT', 47.5723, 15.7893), tracked: true}, {...area('2', 'Arabba', 'IT', 46.4958, 11.8748), tracked: true}];
        const all = searchOptions({'Skigebiet Stuhleck - Semmering': [47.5768, 15.7890]}, eu);
        expect(matchOptions(all, '').map(o => o.label)).toEqual(['Arabba', 'Skigebiet Stuhleck - Semmering']);
        expect(matchOptions(all, 'stuhl').map(o => o.label)).toEqual(['Skigebiet Stuhleck - Semmering']);
    });
    it('puts the ones opened last on top of an empty query, latest first, also those nobody has recorded', () => {
        expect(matchOptions(opts, '', 50, ['eu:3', 'Zell am See']).map(o => [o.label, o.recent])).toEqual([['Hogfjall', true], ['Zell am See', true], ['Kaprun', undefined]]);
        expect(matchOptions(opts, 'kap', 50, ['eu:3']).map(o => o.label)).toEqual(['Kaprun']);
        expect(matchOptions(opts, '', 50, ['gone']).map(o => o.label)).toEqual(['Kaprun', 'Zell am See']);
    });
    it('ignores accents and case', () => {
        expect(matchOptions(opts, 'zoldmezo').map(o => o.label)).toEqual(['Zöldmező']);
        expect(matchOptions(opts, 'ZÖLDMEZŐ').map(o => o.label)).toEqual(['Zöldmező']);
        expect(fold('Ørskog Łódź')).toBe('orskog lodz');
    });
    it('puts prefix matches first', () => {
        expect(matchOptions(opts, 'zell').map(o => o.label)).toEqual(['Zell am See', 'Alpe Zell']);
    });
    it('caps a big list', () => {
        const big = searchOptions({}, Array.from({length: 3000}, (_, i) => area(`i${i}`, `Area ${i}`, 'AT', 1, 1)));
        expect(matchOptions(big, 'a')).toHaveLength(50);
        expect(matchOptions(big, '')).toHaveLength(0);
    });
});

describe('towns near a ski area', () => {
    const vibe: EuArea = {...area('v', 'Síaréna Vibe Park', 'HU'), towns: [{km: 0.9, names: ['Eplény']}, {km: 12, names: ['Veszprém']}]};
    const kreischberg: EuArea = {...area('k', 'Kreischberg'), towns: [{km: 2, names: ['Sankt Georgen ob Murau']}, {km: 5.5, names: ['Murau']}]};
    const found = (eu: EuArea[], q: string) => matchOptions(searchOptions({}, eu), q).map(o => [o.label, o.town]);
    it('finds it, and says by which town', () => {
        expect(found([vibe, kreischberg], 'Eplény')).toEqual([['Síaréna Vibe Park', 'Eplény']]);
        expect(found([vibe, kreischberg], 'epleny')).toEqual([['Síaréna Vibe Park', 'Eplény']]);
        expect(found([vibe, kreischberg], 'murau')).toEqual([['Kreischberg', 'Murau']]);
        expect(found([vibe, kreischberg], 'georgen')).toEqual([['Kreischberg', 'Sankt Georgen ob Murau']]);
    });
    it('is not named when its own name was typed', () => {
        expect(found([kreischberg], 'kreisch')).toEqual([['Kreischberg', undefined]]);
    });
    it('comes after the areas whose own name matches, the nearest town first', () => {
        const eu = [{...area('far', 'Alpe'), towns: [{km: 9, names: ['Zell am See']}]}, {...area('near', 'Berg'), towns: [{km: 1, names: ['Zell am See']}]},
            {...area('part', 'Cima'), towns: [{km: 0.1, names: ['Bad Zell']}]}, area('own', 'Skilifte Zell')];
        expect(found(eu, 'zell').map(([label]) => label)).toEqual(['Skilifte Zell', 'Berg', 'Alpe', 'Cima']);
    });
    it('is found by its other names', () => {
        const eu = [{...area('w', 'Hohe-Wand-Wiese'), towns: [{km: 1, names: ['Wien', 'Bécs', 'Vienna']}]}];
        expect(found(eu, 'becs')).toEqual([['Hohe-Wand-Wiese', 'Bécs']]);
    });
    it('stays with a recorded resort, which is listed once', () => {
        const got = matchOptions(searchOptions({Kreischberg: [47, 12]}, [kreischberg]), 'murau');
        expect(got.map(o => [o.value, o.town])).toEqual([['Kreischberg', 'Murau']]);
    });
    describe('its whole name typed', () => {
        const at = (id: string, name: string, lat: number, lon: number, km: number, ...names: string[]): EuArea => ({...area(id, name, 'AT', lat, lon), towns: [{km, names}]});
        const kitzski = at('k', 'KitzSki', 47.34, 12.32, 0.4, 'Kitzbühel'), pillersee = at('p', 'Pillersee', 47.49, 12.59, 14.2, 'Kitzbühel');
        const borrowed = at('b', 'Male Brusnice (Podgurski Kitzbühel)', 45.81, 15.25, 0.2, 'Male Brusnice');
        const labels = (eu: EuArea[], q: string) => found(eu, q).map(([label]) => label);
        it('puts the area at the town before one far away that borrows the name', () => {
            expect(labels([borrowed, pillersee, kitzski], 'kitzbuhel')).toEqual(['KitzSki', borrowed.name, 'Pillersee']);
        });
        it('keeps the order while only a part of the name is typed', () => {
            expect(labels([borrowed, kitzski], 'kitzbuh')).toEqual([borrowed.name, 'KitzSki']);
        });
        it('keeps an area with the name in its own first when it is close by, or at a town of that name itself', () => {
            const tegernsee = at('t', 'Spitzingsee - Tegernsee', 47.66, 11.88, 7, 'Schliersee'), sonnenbichl = at('s', 'Sonnenbichl', 47.7, 11.72, 2, 'Tegernsee');
            expect(labels([sonnenbichl, tegernsee], 'tegernsee')).toEqual([tegernsee.name, 'Sonnenbichl']);
            const other = at('o', 'Lifte Kitzbühel', 45.81, 15.25, 0.2, 'Kitzbühel am See');
            expect(labels([kitzski, other], 'kitzbuhel')).toEqual([other.name, 'KitzSki']);
        });
        it('keeps an area whose name starts with it first', () => {
            expect(labels([kitzski, at('x', 'Kitzbühel Nord', 60, 20, 1, 'Elsewhere')], 'kitzbuhel')).toEqual(['Kitzbühel Nord', 'KitzSki']);
        });
        it('keeps the order when no area is within 5 km of the town', () => {
            expect(labels([borrowed, pillersee], 'kitzbuhel')).toEqual([borrowed.name, 'Pillersee']);
        });
    });
    it('is read from areas.json; a bad one is left out and its area stays', async () => {
        const f = reply([{id: 'a', name: 'A', lat: 1, lon: 2, towns: [[0.9, 'Eplény'], [2, 'Wien', 'Bécs'], ['x', 'No km'], [3], [4, 5], null]},
            {id: 'b', name: 'B', lat: 1, lon: 2, towns: 'Murau'}, {id: 'c', name: 'C', lat: 1, lon: 2}]);
        const got = await loadEuAreas('u://towns', f);
        expect(got.map(a => a.towns)).toEqual([[{km: 0.9, names: ['Eplény']}, {km: 2, names: ['Wien', 'Bécs']}], undefined, undefined]);
        expect(matchOptions(searchOptions({}, got), 'b').map(o => o.label)).toEqual(['B', 'A']);
    });
});
