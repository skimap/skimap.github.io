import React from 'react';
import { LIFT_COLOR, PISTE_LEGEND } from '../legend';
import { useLang } from '../i18n';
import BottomSheet from './BottomSheet';
import { useBackClose } from './useBackClose';

// Paragraphs of the sheet in both languages; legend labels come from i18n.tsx.
const TEXT = {
  hu: {
    title: 'A Sítérképről',
    lead: 'Sípályák valódi meredekségének vizualizációja valós GPS nyomvonalak alapján.',
    howTitle: 'Hogyan működik?',
    how: 'Síelők által rögzített valós GPS nyomvonalakat dolgozunk fel a pályák tényleges meredekségének kiszámításához. A térképen látható színek a lejtő dőlésszögét jelölik, ami pontosabb képet ad a nehézségről, mint a hagyományos jelölések.',
    keyTitle: 'Színmagyarázat',
    key: 'A színek az európai pályajelölést követik (kék 25%-ig, piros 25–40%, fekete 40% felett), mindegyik árnyalatokra bontva. A meredekséget 60 méteres szakaszokra átlagoljuk.',
    heatBefore: 'A ', heatName: 'Hőtérkép', heatAfter: ' nézet azt mutatja, merre síelnek a legtöbben: minél világosabb a vonal, annál több nyomvonal halad ott.',
    creditsTitle: 'Készítők', idea: 'Ötlet', dev: 'Fejlesztés', data: 'Adatok', dataText: 'OpenSkiMap.org és közösségi beküldések',
    mapData: 'Térkép', mapDataText: 'Az alaptérkép az OpenStreetMap adataiból készül (© OpenStreetMap közreműködők, ODbL) a Protomaps segítségével; a felvonók az OpenSkiData adatai (ODbL). A domborzatárnyékolás a Copernicus DEM GLO-30 alapján készül (© DLR e.V. 2010–2014 és © Airbus 2014–2018, a Copernicus program keretében az Európai Unió és az ESA biztosítja).',
    forecast: 'Előrejelzés', forecastLicence: ' (CC BY 4.0)',
    trees: 'Fák magassága', treesText: 'ETH Zürich, Globális lombkoronamagasság 2020 (Lang és mtsai.), CC BY 4.0',
    source: 'A projekt forráskódja nyílt, elérhető a ', sourceLink: 'GitHubon', privacy: 'Adatvédelmi tájékoztató',
  },
  en: {
    title: 'About Skimap',
    lead: 'The real steepness of ski runs, drawn from real GPS tracks.',
    howTitle: 'How does it work?',
    how: 'We process GPS tracks recorded by skiers to work out how steep the runs really are. The colours on the map show the slope gradient, which says more about difficulty than the signposted colour.',
    keyTitle: 'Colour key',
    key: 'Colours follow the European piste convention (blue up to 25%, red 25–40%, black above 40%), each split into shades. Steepness is averaged over 60 m of track.',
    heatBefore: 'The ', heatName: 'Heat map', heatAfter: ' view shows where people ski most: the brighter the line, the more tracks pass there.',
    creditsTitle: 'Credits', idea: 'Idea', dev: 'Development', data: 'Data', dataText: 'OpenSkiMap.org and community submissions',
    mapData: 'Map', mapDataText: 'The basemap is built from OpenStreetMap data (© OpenStreetMap contributors, ODbL) with Protomaps; lifts come from OpenSkiData (ODbL). Hillshading is derived from Copernicus DEM GLO-30 (© DLR e.V. 2010–2014 and © Airbus 2014–2018, provided under COPERNICUS by the European Union and ESA).',
    forecast: 'Forecast', forecastLicence: ' (CC BY 4.0)',
    trees: 'Tree heights', treesText: 'ETH Zurich Global Canopy Height 2020 (Lang et al.), CC BY 4.0',
    source: 'The source code is open, available on ', sourceLink: 'GitHub', privacy: 'Privacy notice (Hungarian)',
  },
};

interface InfoSheetProps {
  open: boolean;
  onClose: () => void;
}

const InfoSheet: React.FC<InfoSheetProps> = ({ open, onClose }) => {
  const { lang, t } = useLang();
  const x = TEXT[lang];
  useBackClose(open, onClose);

  return (
    <BottomSheet open={open} onClose={onClose} tall label={x.title}>
      <div className="space-y-4 text-gray-600 leading-relaxed">
        <h2 className="text-2xl font-bold text-gray-800 pr-12">{x.title}</h2>

          <p className="text-lg font-medium text-gray-800">
            {x.lead}
          </p>

          <div className="bg-blue-50 p-4 rounded-md border-l-4 border-blue-500">
            <h3 className="font-bold text-blue-800 mb-2">{x.howTitle}</h3>
            <p className="text-sm">
              {x.how}
            </p>
          </div>

          <h3 className="text-xl font-semibold text-gray-800 mt-4">{x.keyTitle}</h3>
          <p className="text-sm">
            {x.key}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            {PISTE_LEGEND.map(group => (
              <div key={group.name}>
                <div className="font-semibold text-gray-800 mb-1">{t(group.name)}</div>
                {group.items.map(item => (
                  <div key={item.label} className="flex items-center">
                    <span className="w-6 h-1.5 rounded mr-2" style={{background: item.color}}></span>{item.label}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="flex items-center text-sm">
            <span className="w-6 h-1 mr-2" style={{background: `repeating-linear-gradient(90deg, ${LIFT_COLOR} 0 5px, transparent 5px 9px)`}}></span>
            {t('lift')}
          </div>
          <p className="text-sm">
            {x.heatBefore}<strong>{x.heatName}</strong>{x.heatAfter}
          </p>

          <h3 className="text-xl font-semibold text-gray-800 mt-4">{x.creditsTitle}</h3>
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>{x.idea}:</strong> Zsélyé Ujvári Mária</li>
            <li><strong>{x.dev}:</strong> Zsély Bence {lang === 'hu' ? 'és' : 'and'} Zsély István</li>
            <li><strong>{x.data}:</strong> {x.dataText}</li>
            <li><strong>{x.mapData}:</strong> {x.mapDataText}</li>
            <li><strong>{x.forecast}:</strong> <a href='https://open-meteo.com/' className='text-blue-500 hover:underline'>Open-Meteo.com</a>{x.forecastLicence}</li>
            <li><strong>{x.trees}:</strong> <a href='https://langnico.github.io/globalcanopyheight/' className='text-blue-500 hover:underline'>{x.treesText}</a></li>
          </ul>

          <p className="text-xs text-gray-400 mt-8 border-t pt-4">
            {x.source}<a href='https://github.com/skimap/skimap.github.io' className='text-blue-500 hover:underline'>{x.sourceLink}</a>.
            {' '}<a href='adatvedelem/' className='text-blue-500 hover:underline'>{x.privacy}</a>
          </p>
          <p className="text-xs text-gray-400">{__APP_VERSION__}</p>
              </div>
    </BottomSheet>
  );
};

export default InfoSheet;
