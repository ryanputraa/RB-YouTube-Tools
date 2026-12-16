import { describe, it, expect } from 'vitest'
import { LANGUAGES } from './languages'

describe('LANGUAGES', () => {
  it('has unique codes and names for every entry', () => {
    expect(new Set(LANGUAGES.map((l) => l.code)).size).toBe(LANGUAGES.length)
    expect(new Set(LANGUAGES.map((l) => l.name)).size).toBe(LANGUAGES.length)
    for (const l of LANGUAGES) {
      expect(l.code).toMatch(/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/)
      expect(l.nativeName.trim()).not.toBe('')
    }
  })

  it('includes English', () => {
    expect(LANGUAGES.some((l) => l.code === 'en')).toBe(true)
  })
})
