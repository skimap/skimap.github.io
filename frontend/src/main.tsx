import React from 'react'
import ReactDOM from 'react-dom/client'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import App from './App.tsx'
import {pmtilesProtocol} from './map/protocol'
import {cachingProtocol} from './offline/protocol'
import {currentAlternatives, tileProtocol, tileStore} from './offline/runtime'
import {reportNetworkFailure, reportNetworkSuccess} from './offline/status'
import {LangProvider} from './i18n'
import './index.css'

// Tiles come out of .pmtiles archives on R2 through HTTP range requests.
// Every loaded tile is kept in IndexedDB, and stored tiles are served when the network fails.
maplibregl.addProtocol('pmtiles', cachingProtocol(pmtilesProtocol(tileProtocol), {
  store: tileStore,
  online: () => navigator.onLine,
  onNetworkFailure: reportNetworkFailure,
  onNetworkSuccess: reportNetworkSuccess,
  alternatives: currentAlternatives,
}))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LangProvider>
      <App />
    </LangProvider>
  </React.StrictMode>,
)
