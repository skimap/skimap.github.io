import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import {BackupRowView, backupView, type BackupView} from './BackupRow'

const NOW = new Date(2026, 11, 26, 16, 0)
const copy = (day: number) => new Date(2026, 11, day, 5, 24).toISOString()
const view = (backup: BackupView) => renderToStaticMarkup(<LangProvider><BackupRowView backup={backup} now={NOW}/></LangProvider>)

describe('BackupRowView', () => {
  it('shows a good last copy with its time and the nights', () => {
    const h = view({set_up: true, copies: [copy(24), copy(25), copy(26)]})
    expect(h).toContain('Today 05:24')
    expect(h).toContain('Copies on the home server: 3')
    expect(h).toContain('aria-label="3 of the last 14 nights saved"')
    expect(h).not.toContain('text-danger')
  })
  it('turns red and says when the last good copy was', () => {
    const h = view({set_up: true, copies: [copy(22), copy(23)]})
    expect(h).toContain('3 days ago')
    expect(h).toMatch(/Last good copy reported: 23 December.*05:24\. Check the log on the home server/)
    expect(h).toContain('text-danger')
  })
  it('says why there is nothing to show', () => {
    expect(view('failed')).toContain('Could not check')
    expect(view({set_up: false, copies: []})).toContain('Not set up yet')
    expect(view({set_up: true, copies: []})).toContain('No copy yet')
  })
})

describe('backupView', () => {
  it('reads an older day server as not set up', () => {
    expect(backupView({ok: false, status: 404, code: 'not_found'})).toEqual({set_up: false, copies: []})
    expect(backupView({ok: false, status: 'offline'})).toBe('failed')
  })
})
