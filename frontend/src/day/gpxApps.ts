// Where a skier's recording comes from: the apps that give a GPX file with the times in it.
// An app is listed only when its steps were read on the maker's own page (or done on a phone) and what its
// files look like is known and covered by a test (gpxApps.test.ts). Checked in December 2026:
//  - Strava: its page, updated 14 September 2026; four of its files are in the archive.
//  - Slopes: its page, updated 15 November 2026; the opening of two published files (it writes the height twice).
//  - Garmin Connect: its page as the search engine keeps it; published GPX and FIT files. Nobody here has tried its
//    website on a phone.
//  - Not listed: Ski Tracks and Samsung Health (files in the archive, steps not confirmed), iSKI (no steps on its page).
import type {StringKey} from '../i18n'

export interface GpxApp {
  name: string
  /** One or two sentences: what to tap. */
  steps: StringKey
  /** The maker's own help page. */
  help: string
}

export const GPX_APPS: GpxApp[] = [
  {name: 'Strava', steps: 'gpx.strava', help: 'https://support.strava.com/en-us/articles/15401919-how-do-i-export-my-strava-data'},
  {name: 'Slopes', steps: 'gpx.slopes', help: 'https://slopes.helpscoutdocs.com/article/13-can-i-export-my-data'},
  {name: 'Garmin Connect', steps: 'gpx.garmin', help: 'https://support.garmin.com/en-US/?faq=W1TvTPW8JZ6LfJSfK512Q8'},
]
