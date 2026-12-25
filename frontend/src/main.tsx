import React from 'react'
import ReactDOM from 'react-dom/client'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import App from './App.tsx'
import {pmtilesProtocol} from './map/protocol'
import {cachingProtocol} from './offline/protocol'
import {currentAlternatives, forgetArchive, tileProtocol, tileStore} from './offline/runtime'
import {captureInstallPrompt} from './offline/install'
import {applyUpdatesWhenHidden, checkForUpdates, setPendingUpdate} from './offline/update'
import {registerSW} from 'virtual:pwa-register'
import {reportNetworkFailure, reportNetworkSuccess} from './offline/status'
import {LangProvider} from './i18n'
import './index.css'
import {blockPageZoom} from './ui/pageZoom'
import ErrorScreen from './components/ErrorScreen'
import {watchOops} from './oops'
import {buildGone} from './map/newBuild'
import {installTextScale} from './ui/textScale'

// Tiles come out of .pmtiles archives on R2 through HTTP range requests.
// Every loaded tile is kept in IndexedDB, and stored tiles are served when the network fails.
maplibregl.addProtocol('pmtiles', cachingProtocol(pmtilesProtocol(tileProtocol), {
  store: tileStore,
  online: () => navigator.onLine,
  onNetworkFailure: reportNetworkFailure,
  onNetworkSuccess: reportNetworkSuccess,
  alternatives: currentAlternatives,
  onArchiveFailure: forgetArchive,
  onGone: buildGone,
}))

watchOops()
captureInstallPrompt()
blockPageZoom()
installTextScale(document)

// A new app version waits until it is safe (the person left the app, or is idle and nothing is busy),
// then replaces the old one (no prompt). The app also looks for new versions now and then.
const updateSW = registerSW({
  onNeedRefresh: () => setPendingUpdate(() => { void updateSW(true); }),
  onRegisteredSW: (_url, registration) => { if (registration) checkForUpdates(registration) },
})
applyUpdatesWhenHidden()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LangProvider>
      <ErrorScreen><App /></ErrorScreen>
    </LangProvider>
  </React.StrictMode>,
)
