import {expect, it} from 'vitest'
import {hoursText} from './hours'

it.each([
    ['Mo-Su 09:00-17:00', ['Mon–Sun 09:00–17:00'], ['H–V 09:00–17:00']],
    ['Dec-Apr: Mo-Su 09:00-16:30; Tu off', ['Dec–Apr: Mon–Sun 09:00–16:30', 'Tue closed'], ['Dec.–ápr.: H–V 09:00–16:30', 'K zárva']],
    ['Dec 15-Apr 10 10:00-14:00,17:00-22:00', ['Dec 15–Apr 10 10:00–14:00, 17:00–22:00'], ['Dec. 15–ápr. 10 10:00–14:00, 17:00–22:00']],
    ['Mo Off; Fr Closed', ['Mon closed', 'Fri closed'], ['H zárva', 'P zárva']],
    ['09:00+; PH off', ['09:00+', 'Public holidays closed'], ['09:00+', 'Ünnepnap zárva']],
    ['24/7', ['Always open'], ['Mindig nyitva']],
])('%s', (osm, en, hu) => {
    expect(hoursText(osm, 'en')).toEqual(en)
    expect(hoursText(osm, 'hu')).toEqual(hu)
})

it.each(['', 'sunrise-sunset', 'Mo-Su 09:00-17:00 "bei Skibetrieb"', 'week 1-20 Mo 10:00-12:00', 'Mo[1] 10:00-12:00', 'by appointment', '2024 Dec 01 open || off', 'constructor 10:00'])(
    'says nothing for %j', osm => expect(hoursText(osm, 'en')).toBeNull())
