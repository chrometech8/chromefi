import { describe, expect, it } from 'vitest'
import { ALIAS_MAX_LENGTH, aliasError } from './aliasRules.ts'

describe('aliasError', () => {
  it('accepts names with accents and punctuation', () => {
    expect(aliasError('Plaza ñ #3 - Market (2/F)')).toBeUndefined()
    expect(aliasError('')).toBeUndefined()
  })
  it('refuses what the router cannot carry', () => {
    expect(aliasError('Say "hi"')).toBeDefined()
    expect(aliasError('back\\slash')).toBeDefined()
    expect(aliasError('tab\there')).toBeDefined()
    expect(aliasError('x'.repeat(ALIAS_MAX_LENGTH + 1))).toBeDefined()
  })
})
