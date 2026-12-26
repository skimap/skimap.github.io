// What the file chooser offers for a ski day.
const KINDS = '.gpx,.fit,.zip,application/gpx+xml,application/zip'

/** Android goes by the type an app gave the file, and for GPX and FIT that is often only "some bytes". */
export const fileAccept = (userAgent: string): string => /Android/.test(userAgent) ? `${KINDS},application/octet-stream` : KINDS
