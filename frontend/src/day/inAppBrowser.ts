// Links tapped inside Facebook or Instagram open in that app's own browser, where Google refuses to sign people in.
export type InApp = 'facebook' | 'instagram'

export function inAppBrowser(userAgent: string): InApp | null {
  if (/FBAN\/|FBAV\/|FB_IAB\//.test(userAgent)) return 'facebook'
  return userAgent.includes('Instagram ') ? 'instagram' : null
}
