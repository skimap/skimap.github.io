from urllib import request
from datetime import datetime, timedelta

import json

# Convert a JS millisecond timestamp to a time string in local time, shifted back z hours
# (manual timezone correction). Same result as the former js2py `new Date(e)` call, without
# evaluating downloaded data as JavaScript, and no negative hours around midnight.
def toDate(e, z = 2):
    date = datetime.fromtimestamp(float(e) / 1000) - timedelta(hours=z)
    return date.strftime('%H:%M:%S')

while True:
    # The base url for iSki shares (TLS certificates are verified)
    base = input("Share link: ").split('?')[0]
    if base == "":
        break
    print(base)
        # Parse the date from the page
    html = request.urlopen(base).read().decode('utf-8')
    date = html[html.find('<br />'):html.find(' °C')].split(' ')[-2].replace(',','').split('/')
    date = f'{date[2]}-{date[0]}-{date[1]}'

    # Load and serialize data points
    data = json.loads(json.loads(json.dumps(request.urlopen(base + '/geometry.json').read().decode('utf-8'))))

    # Create GPX file template
    with open(f'tracks/raw/{date}.gpx', 'w') as file:
        file.write('<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n')
        file.write('<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd" version="1.1" creator="gpx.py">\n')
        file.write('\t<trk>\n')
        file.write('\t\t<name>ski</name>\n')
        file.write('\t\t<type>Snowboarding</type>\n')
        file.write('\t\t<trkseg>\n')

        # Convert to trackpoints
        for p in data['path']:
            file.write(f'\t\t\t<trkpt lat="{p["lat"]}" lon="{p["lng"]}">\n')
            file.write(f'\t\t\t\t<ele>{p["elevation"]}</ele>\n')
            file.write(f'\t\t\t\t<time>{date}T{toDate(p["time"])}.000Z</time>\n')
            file.write(f'\t\t\t</trkpt>\n')

        file.write('\t\t</trkseg>')
        file.write('\t</trk>')
        file.write('</gpx>')