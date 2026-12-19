// The studio page (studio/index.html): no service worker, no install prompt, no page-zoom lock.
import React from 'react'
import ReactDOM from 'react-dom/client'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import {Protocol} from 'pmtiles'
import {LangProvider} from '../i18n'
import {pmtilesProtocol} from '../map/protocol'
import '../index.css'
import StudioApp from './StudioApp'

const protocol = new Protocol()
maplibregl.addProtocol('pmtiles', pmtilesProtocol(protocol))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LangProvider>
      <StudioApp />
    </LangProvider>
  </React.StrictMode>,
)
