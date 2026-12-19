import {describe, expect, it} from 'vitest'
import {inviteProblem, inviteUrl, parseInvite} from './invite'

const G = 'AbC_-123456789012345xy'.slice(0, 22)

describe('invite', () => {
  it('round-trips', () => {
    const url = inviteUrl('https://x.hu/', G, '#14/47.1/19.2')
    expect(url).toBe(`https://x.hu/?group=${G}#14/47.1/19.2`)
    expect(parseInvite(new URL(url).search)).toBe(G)
  })
  it('rejects ids that are not 22 characters of the alphabet', () => {
    expect(parseInvite('?group=short')).toBeNull()
    expect(parseInvite(`?group=${G}x`)).toBeNull()
    expect(parseInvite(`?group=${G.slice(0, 21)}!`)).toBeNull()
    expect(parseInvite('')).toBeNull()
  })
  it('ignores other parameters', () => {
    expect(parseInvite(`?pin=1,2&group=${G}&x=1`)).toBe(G)
    expect(parseInvite('?pin=1,2')).toBeNull()
  })
})

describe('inviteProblem', () => {
  it('flags a malformed id', () => expect(inviteProblem('?group=bogus', true)).toBe(true))
  it('accepts a valid id on a live site', () => expect(inviteProblem(`?group=${G}`, true)).toBe(false))
  it('flags a valid id when the site has no live server', () => expect(inviteProblem(`?group=${G}`, false)).toBe(true))
  it('is false with no group parameter', () => {
    expect(inviteProblem('', true)).toBe(false)
    expect(inviteProblem('?pin=1,2', false)).toBe(false)
  })
})
