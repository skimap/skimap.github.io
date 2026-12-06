import React from 'react'
import ReactDOM from 'react-dom/client'
import maplibregl from 'maplibre-gl'
import {Protocol} from 'pmtiles'
import 'maplibre-gl/dist/maplibre-gl.css'
import App from './App.tsx'
import {LangProvider} from './i18n'
import './index.css'

// Tiles come out of .pmtiles archives on R2 through HTTP range requests.
maplibregl.addProtocol('pmtiles', new Protocol().tile)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LangProvider>
      <App />
    </LangProvider>
  </React.StrictMode>,
)
