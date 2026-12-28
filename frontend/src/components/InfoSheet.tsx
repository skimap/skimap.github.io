import React from 'react';
import { LIFT_COLOR, PISTE_LEGEND } from '../legend';
import { useLang } from '../i18n';
import BottomSheet from './BottomSheet';
import { useBackClose } from './useBackClose';
import { ListGroup } from '../ui/List';

const CELL = 'm-0 px-4 py-3 text-subhead text-ink-2';
const LINK = 'text-accent-text underline underline-offset-2 active:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text';

// Paragraphs of the sheet in both languages; legend labels come from i18n.tsx.
const TEXT = {
  hu: {
    lead: 'Sípályák valódi meredekségének vizualizációja valós GPS nyomvonalak alapján.',
    howTitle: 'Hogyan működik?',
    how: 'Síelők által felvett valós GPS nyomvonalakat dolgozunk fel a pályák tényleges meredekségének kiszámításához. A térképen látható színek a lejtő dőlésszögét jelölik, ami pontosabb képet ad a nehézségről, mint a hagyományos jelölések.',
    keyTitle: 'Színmagyarázat',
    key: 'A színek az európai pályajelölést követik (kék 25%-ig, piros 25–40%, fekete 40% felett), mindegyik árnyalatokra bontva. A meredekséget 60 méteres szakaszokra átlagoljuk.',
    heatBefore: 'A ', heatName: 'Népszerű pályák', heatAfter: ' nézet azt mutatja, merre síelnek a legtöbben: minél világosabb a vonal, annál több felvett lesiklás halad ott.',
    creditsTitle: 'Készítők', idea: 'Ötlet', dev: 'Fejlesztés', frontend: 'Közreműködés (frontend)', data: 'Adatok', dataText: 'OpenSkiData / OpenSkiMap.org és közösségi beküldések. Az OpenSkiData forrásai: ',
    mapData: 'Térkép', mapDataText: 'Az alaptérkép az OpenStreetMap adataiból készül (© OpenStreetMap közreműködők, ODbL) a Protomaps segítségével; a felvonók és a pályák az OpenSkiData adatai (ODbL). Az ezekből készült térképadat szintén az ODbL szerint használható fel.',
    heights: 'Magasságok', heightsText: 'A domborzatárnyékolás, az árnyék és helyenként a meredekség a Copernicus WorldDEM-30 felhasználásával készült, © DLR e.V. 2010–2014 és © Airbus Defence and Space GmbH 2014–2018, a COPERNICUS keretében az Európai Unió és az ESA biztosítja; minden jog fenntartva. A Copernicus programért jogszabály vagy megbízás alapján felelős szervezetek nem vállalnak felelősséget a Copernicus WorldDEM-30 semmilyen felhasználásáért.',
    forecast: 'Előrejelzés', forecastLicence: ' (CC BY 4.0)',
    open: 'Mi van nyitva', openRest: ' (CC BY 4.0), a síterepek saját oldalairól; a dél-tiroli liftek üzemideje: ',
    trees: 'Fák magassága', treesText: 'ETH Zürich, Globális lombkoronamagasság 2020 (Lang és mtsai.), CC BY 4.0',
    source: 'A projekt forráskódja nyílt, elérhető a ', sourceLink: 'GitHubon', privacy: 'Adatvédelmi tájékoztató', licences: 'Felhasznált programok és betűk licencei',
  },
  en: {
    lead: 'The real steepness of ski runs, drawn from real GPS tracks.',
    howTitle: 'How does it work?',
    how: 'We process GPS tracks recorded by skiers to work out how steep the runs really are. The colours on the map show the slope gradient, which says more about difficulty than the signposted colour.',
    keyTitle: 'Colour key',
    key: 'Colours follow the European piste convention (blue up to 25%, red 25–40%, black above 40%), each split into shades. Steepness is averaged over 60 m of track.',
    heatBefore: 'The ', heatName: 'Popular runs', heatAfter: ' view shows where people ski most: the brighter the line, the more recorded runs pass there.',
    creditsTitle: 'Credits', idea: 'Idea', dev: 'Development', frontend: 'Contributions (frontend)', data: 'Data', dataText: 'OpenSkiData / OpenSkiMap.org and community submissions. OpenSkiData is made from: ',
    mapData: 'Map', mapDataText: 'The basemap is built from OpenStreetMap data (© OpenStreetMap contributors, ODbL) with Protomaps; lifts and runs come from OpenSkiData (ODbL). The map data made from them may be reused under the ODbL too.',
    heights: 'Heights', heightsText: 'The hillshading, the shade and in places the steepness are produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.',
    forecast: 'Forecast', forecastLicence: ' (CC BY 4.0)',
    open: 'What is open', openRest: " (CC BY 4.0), from the resorts' own pages; the hours of lifts in South Tyrol: ",
    trees: 'Tree heights', treesText: 'ETH Zurich Global Canopy Height 2020 (Lang et al.), CC BY 4.0',
    source: 'The source code is open, available on ', sourceLink: 'GitHub', privacy: 'Privacy notice', licences: 'Licences of the software and fonts used',
  },
};

/** The sources openskidata.org asks to credit. */
const SKI_DATA_SOURCES = [
  ['© OpenStreetMap (ODbL)', 'https://www.openstreetmap.org/copyright'],
  ['Skimap.org', 'https://skimap.org/'],
  ['Who’s On First', 'https://whosonfirst.org/'],
  ['© Mapterhorn', 'https://mapterhorn.com/attribution'],
];

interface InfoSheetProps {
  open: boolean;
  onClose: () => void;
}

const InfoSheet: React.FC<InfoSheetProps> = ({ open, onClose }) => {
  const { lang, t } = useLang();
  const x = TEXT[lang];
  useBackClose(open, onClose);

  return (
    <BottomSheet open={open} onClose={onClose} title={t('more.about')} size="resizable" memory="about">
      <div className="flex flex-col gap-5 text-body text-ink">
        <p className="m-0 text-body font-semibold">{x.lead}</p>

        <ListGroup label={x.howTitle}>
          <p className={CELL}>{x.how}</p>
        </ListGroup>

        <ListGroup label={x.keyTitle}>
          <p className={CELL}>{x.key}</p>
          <div className={`${CELL} grid grid-cols-1 sm:grid-cols-3 gap-3`}>
            {PISTE_LEGEND.map(group => (
              <div key={group.name}>
                <div className="font-semibold text-ink mb-1">{t(group.name)}</div>
                {group.items.map(item => (
                  <div key={item.label} className="flex items-center min-h-6">
                    <span className="w-6 h-1.5 rounded-[2px] mr-2 shrink-0" style={{background: item.color}} aria-hidden="true"></span>{item.label}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className={`${CELL} flex items-center`}>
            <span className="w-6 h-1 mr-2 shrink-0" style={{background: `repeating-linear-gradient(90deg, ${LIFT_COLOR} 0 5px, transparent 5px 9px)`}} aria-hidden="true"></span>
            {t('lift')}
          </div>
          <p className={CELL}>{x.heatBefore}<strong className="text-ink">{x.heatName}</strong>{x.heatAfter}</p>
        </ListGroup>

        <ListGroup label={x.creditsTitle}>
          <p className={CELL}><strong className="text-ink">{x.idea}:</strong> Zsélyné Ujvári Mária</p>
          <p className={CELL}><strong className="text-ink">{x.dev}:</strong> Zsély Bence {lang === 'hu' ? 'és' : 'and'} Zsély István</p>
          <p className={CELL}><strong className="text-ink">{x.frontend}:</strong> Raisz Olivér</p>
          <p className={CELL}><strong className="text-ink">{x.data}:</strong> {x.dataText}
            {SKI_DATA_SOURCES.map(([name, href], i) => <React.Fragment key={href}>{i > 0 && ', '}<a href={href} target="_blank" rel="noopener" className={LINK}>{name}</a></React.Fragment>)}.</p>
          <p className={CELL}><strong className="text-ink">{x.mapData}:</strong> {x.mapDataText}</p>
          <p className={CELL}><strong className="text-ink">{x.heights}:</strong> {x.heightsText}</p>
          <p className={CELL}><strong className="text-ink">{x.forecast}:</strong> <a href="https://open-meteo.com/" className={LINK}>Open-Meteo.com</a>{x.forecastLicence}</p>
          <p className={CELL}><strong className="text-ink">{x.open}:</strong> <a href="https://liftradar.eu/" className={LINK}>LiftRadar</a>{x.openRest}<a href="https://opendatahub.com/" className={LINK}>Open Data Hub</a> (CC0)</p>
          <p className={CELL}><strong className="text-ink">{x.trees}:</strong> <a href="https://langnico.github.io/globalcanopyheight/" className={LINK}>{x.treesText}</a></p>
        </ListGroup>

        <ListGroup>
          <p className={CELL}>{x.source}<a href="https://github.com/skimap/skimap.github.io" className={LINK}>{x.sourceLink}</a>.</p>
          <a href="adatvedelem/" target="_blank" rel="noopener" className={`${LINK} min-h-[44px] flex items-center px-4 py-2`}>{x.privacy}</a>
          <a href="third-party-licenses.txt" target="_blank" rel="noopener" className={`${LINK} min-h-[44px] flex items-center px-4 py-2`}>{x.licences}</a>
        </ListGroup>
        <p className="m-0 text-footnote text-ink-2">{__APP_VERSION__}</p>
      </div>
    </BottomSheet>
  );
};

export default InfoSheet;
