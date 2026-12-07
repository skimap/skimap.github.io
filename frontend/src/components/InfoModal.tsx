import React, { useEffect, useRef } from 'react';
import { LIFT_COLOR, PISTE_LEGEND } from '../legend';
import { useLang } from '../i18n';

// Paragraphs of the modal in both languages; legend labels come from i18n.tsx.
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
    source: 'A projekt forráskódja nyílt, elérhető a ', sourceLink: 'GitHubon', privacy: 'Adatvédelmi tájékoztató', close: 'Bezárás',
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
    source: 'The source code is open, available on ', sourceLink: 'GitHub', privacy: 'Privacy notice (Hungarian)', close: 'Close',
  },
};

interface InfoModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const InfoModal: React.FC<InfoModalProps> = ({ isOpen, onClose }) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const { lang, t } = useLang();
  const x = TEXT[lang];

  // Close on Escape key
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  // Close on click outside the modal
  const handleBackdropClick = (e: React.MouseEvent) => {
    if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div 
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-black bg-opacity-50 backdrop-blur-sm p-4"
      onClick={handleBackdropClick}
    >
      <div 
        ref={modalRef}
        className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto flex flex-col"
      >
        {/* Fejléc */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <h2 className="text-2xl font-bold text-gray-800">{x.title}</h2>
          <button 
            onClick={onClose}
            aria-label={x.close}
            className="text-gray-500 hover:text-gray-700 transition-colors"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 text-gray-600 leading-relaxed">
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
          </ul>

          <p className="text-xs text-gray-400 mt-8 border-t pt-4">
            {x.source}<a href='https://github.com/skimap/skimap.github.io' className='text-blue-500 hover:underline'>{x.sourceLink}</a>.
            {' '}<a href='adatvedelem/' className='text-blue-500 hover:underline'>{x.privacy}</a>
          </p>
          <p className="text-xs text-gray-400">{__APP_VERSION__}</p>
        </div>
      </div>
    </div>
  );
};

export default InfoModal;