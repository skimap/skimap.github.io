// Where a skier's recording comes from: the apps that give a GPX file with the times in it.
// An app is listed only when its steps were read on the maker's own page (or done on a phone) and a file
// it wrote was read by parseGpx with times. Checked on 24 December 2026:
//  - Strava: its page, updated 14 September 2026; four of its files are in the archive.
//  - Not listed yet: Slopes (steps read, no file tried), Ski Tracks and Samsung Health (files in the archive,
//    steps not confirmed), iSKI (no steps on its page), Garmin Connect (its page could not be read).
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
]
