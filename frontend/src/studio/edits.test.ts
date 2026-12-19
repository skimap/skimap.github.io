import {expect, it} from 'vitest'
import {readProjectFile} from '../testSupport'
import type {Edits} from './api'
import {applyEdits} from './edits'

interface Case { name: string; pieces: number[][]; edits: Edits | null; out: unknown }
const cases: Case[] = JSON.parse(readProjectFile('../tests/fixtures/edits_cases.json'))
it.each(cases)('$name matches the server', c => expect(applyEdits(c.pieces, c.edits)).toEqual(c.out))
