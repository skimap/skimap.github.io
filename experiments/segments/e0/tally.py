"""Merge the page's answers into answers.json and compare them with the drafts.

    python tally.py EXPORT     (one JSON object per line with a "data" field, as the page's store lists them,
                                or the text of the page's "Copy my answers")
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).parent
IDS = re.compile(r'(hochkar|kreischberg|kaprun|nassfeld|day)-\d\d')


def rows(text):
    got = json.loads(text) if text.lstrip().startswith('[') else [
        json.loads(ln[ln.index('{'):])['data'] for ln in text.splitlines() if '{' in ln and '"data"' in ln]
    for v in got:  # keep only what the page writes: the store is input like any other
        if v.get('who') in ('a', 'b') and v.get('a') in ('yes', 'no', 'unsure') and IDS.fullmatch(str(v.get('id'))):
            fix = {str(int(k)): x for k, x in (v.get('fix') or {}).items() if x in ('lift', 'ski', 'rise', 'stop')}
            yield v['who'], v['id'], {'a': v['a'], **({'fix': dict(sorted(fix.items(), key=lambda f: int(f[0])))} if fix else {})}


def main():
    path = HERE / 'answers.json'
    kept = json.loads(path.read_text()) if path.exists() else {'a': {}, 'b': {}}
    for who, pid, v in rows(Path(sys.argv[1]).read_text()):
        kept[who][pid] = v
    path.write_text('{\n' + ',\n'.join(
        f'"{w}": {{\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(v)}' for k, v in sorted(kept[w].items())) + '\n}'
        for w in 'ab') + '\n}\n')
    places = json.loads((HERE / 'places.json').read_text())
    for split in ('tune', 'final'):
        n = Counter((p['draft'], kept['a'][p['id']]['a']) for p in places if p['split'] == split and p['id'] in kept['a'])
        print(split, ', '.join(f'draft {d} -> {a}: {c}' for (d, a), c in sorted(n.items())))
    both = [p['id'] for p in places if p['id'] in kept['a'] and p['id'] in kept['b']]
    print('answered by two people:', len(both), 'of', sum(bool(p.get('two_people')) for p in places),
          'agree:', sum(kept['a'][i]['a'] == kept['b'][i]['a'] for i in both))
    days = json.loads((HERE / 'days.json').read_text())
    for d in days:
        v = kept['a'].get(d['id'])
        if v:
            moved = Counter((d['cuts'][int(i)][0], k) for i, k in v.get('fix', {}).items())
            print(d['id'], d['place'], d['split'], v['a'], f"{sum(moved.values())} of {len(d['cuts'])} stretches",
                  ', '.join(f'{a} -> {b}: {c}' for (a, b), c in moved.items()))


if __name__ == '__main__':
    main()
