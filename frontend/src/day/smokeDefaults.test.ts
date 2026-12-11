import {describe, expect, it} from 'vitest'
import {readProjectFile} from '../testSupport'

describe('e2e smoke defaults', () => {
  const src = readProjectFile('e2e/smoke.mjs')
  it('keeps screenshots under os.tmpdir() unless --shots says otherwise, never in a session path', () => {
    expect(src).not.toMatch(/\/tmp\/claude/)
    expect(src).toMatch(/const DAY_SHOTS = arg\('--shots'\) \?\? path\.join\(work, /)
    expect(src).toMatch(/const work = fs\.mkdtempSync\(path\.join\(os\.tmpdir\(\)/)
  })
})
