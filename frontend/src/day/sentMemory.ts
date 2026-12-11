// What this phone has already put on the map, per account, so a later pick of the same files does not spend the
// daily limit again. A file is told by name + size + last-modified; only the last 500 are kept.
const MAX_KEYS = 500
const storeKey = (account: string) => `skimap.day.sent.${account}`

export const fileKey = (f: File): string => `${f.name}|${f.size}|${f.lastModified}`

function read(account: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(storeKey(account)) ?? '[]')
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : []
  } catch { return [] }
}

export function wasSent(account: string | null, file: File): boolean {
  return account !== null && read(account).includes(fileKey(file))
}

export function rememberSent(account: string | null, file: File): void {
  if (account === null) return
  const key = fileKey(file)
  const keys = read(account).filter(k => k !== key)
  keys.push(key)
  try { localStorage.setItem(storeKey(account), JSON.stringify(keys.slice(-MAX_KEYS))) } catch { /* private mode or full: forgetting is safe */ }
}
