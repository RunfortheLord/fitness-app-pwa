import { describe, it, expect } from 'vitest'
import { changeBetween, reviewTraining } from './progressReview'

describe('progress review', () => {
  it('compares month to date and clamps to a shorter leap month', () => {
    const data = reviewTraining('2024-03-31', [], [], [])
    expect(data.prior.start).toBe('2024-02-01')
    expect(data.prior.end).toBe('2024-02-29')
    expect(data.current.end).toBe('2024-03-31')
    expect(data.weeks[0].start).toBe('2024-03-04')
    expect(data.weeks[3].average).toBeNull()
  })
  it('crosses calendar years and avoids infinite growth from zero', () => {
    const data = reviewTraining('2026-01-06', [], [], [])
    expect(data.prior.end).toBe('2025-12-06')
    expect(changeBetween(0, 10)).toEqual({ delta: 10, percent: null })
    expect(changeBetween(120, 90)).toEqual({ delta: -30, percent: -25 })
  })
})
