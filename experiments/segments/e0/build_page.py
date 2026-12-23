"""Put the drafts into the phone page:  python build_page.py OUT_DIR  ->  OUT_DIR/index.html

The page holds pictures in metres around each place: no coordinates, dates, file names or drafted answers.
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).parent
ORDER = ('Hochkar', 'Kreischberg', 'Kaprun, Kitzsteinhorn', 'Nassfeld')


def main():
    out = Path(sys.argv[1])
    places, pics = (json.loads((out / f).read_text()) for f in ('places.json', 'pictures.json'))
    days, dpics = (json.loads((out / f).read_text()) for f in ('days.json', 'day_pictures.json'))
    places.sort(key=lambda p: (ORDER.index(p['resort']), p['id']))
    days.sort(key=lambda d: d['split'] != 'tune')
    data = {'places': [{'id': p['id'], 'resort': p['resort'], 'two': bool(p.get('two_people')), 'pic': pics[p['id']]} for p in places],
            'days': [{'id': d['id'], 'place': d['place'], 'pic': dpics[d['id']]} for d in days]}
    text = json.dumps(data, separators=(',', ':'), ensure_ascii=False).replace('<', '\\u003c')
    (out / 'index.html').write_text((HERE / 'page.html').read_text().replace('/*DATA*/', text))
    print(len(places), 'places,', len(days), 'days,', round((out / 'index.html').stat().st_size / 1e6, 1), 'MB')


if __name__ == '__main__':
    main()
