// The page that other sites show in an iframe (embed/index.html): the map of one ski area. No service worker, no account,
// and nothing is kept on the visitor's device.
import React from 'react'
import ReactDOM from 'react-dom/client'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import {Protocol} from 'pmtiles'
import ErrorScreen from '../components/ErrorScreen'
import {LangProvider} from '../i18n'
import {pmtilesProtocol} from '../map/protocol'
import {cachingProtocol} from '../offline/protocol'
import {watchOops} from '../oops'
import '../index.css'
import './embed.css'
import EmbedApp from './EmbedApp'
import {readEmbed} from './link'

/** A build's files stay for a few days at least, so only a page left open that long finds them gone. */
const OLD_PAGE_MS = 3600_000

const protocol = new Protocol()
// The app's own layer around the archives, for its second tries; without a store it keeps nothing.
maplibregl.addProtocol('pmtiles', cachingProtocol(pmtilesProtocol(protocol), {
  store: Promise.resolve(null),
  online: () => navigator.onLine,
  onNetworkFailure: () => {},
  onNetworkSuccess: () => {},
  alternatives: () => [],
  onArchiveFailure: url => { protocol.tiles.delete(url) },
  onGone: () => { if (performance.now() > OLD_PAGE_MS) window.location.reload() },
}))

watchOops()

const ask = readEmbed(window.location.search)
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LangProvider fixed={ask.lang}>
      <ErrorScreen><EmbedApp slug={ask.slug}/></ErrorScreen>
    </LangProvider>
  </React.StrictMode>,
)
