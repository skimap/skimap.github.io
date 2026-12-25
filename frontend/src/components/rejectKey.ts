import type {RejectCode} from '../day/dayState'
import type {StringKey} from '../i18n'

/** The sentence for each reason a day is turned away, shared by the single-day view and the batch list. */
export const REJECT_KEY: Record<RejectCode, StringKey> = {
    no_skiing: 'day.reject.no_skiing', too_many_parts: 'day.reject.too_many_parts', too_long: 'day.reject.too_long',
    not_gpx: 'day.reject.not_gpx', no_height: 'day.reject.no_height', doctype: 'day.reject.doctype', too_large: 'day.reject.too_large',
    upload_limit: 'day.reject.upload_limit', full: 'day.reject.full', sign_in: 'day.reject.sign_in',
    duplicate: 'day.reject.duplicate',
};
