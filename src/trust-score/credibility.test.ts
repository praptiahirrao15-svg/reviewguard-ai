import { describe, expect, it } from 'vitest'
import { calculateReviewerCredibility, credibilityLevel } from './credibility'

const reliable = { accountAgeScore: 90, verifiedPurchaseScore: 90, genuineHistoryScore: 90, reviewFrequencyScore: 90, reportHistoryScore: 100, confirmedFakeScore: 100, productDiversityScore: 80, helpfulnessScore: 50, profileCompletionScore: 80, accountStatus: 'active' as const }
describe('reviewer credibility', () => {
  it('is deterministic and clamped', () => expect(calculateReviewerCredibility(reliable)).toBe(89.5))
  it('applies account status protections', () => {
    expect(calculateReviewerCredibility({ ...reliable, accountStatus: 'warned' })).toBe(74.5)
    expect(calculateReviewerCredibility({ ...reliable, accountStatus: 'suspended' })).toBe(20)
    expect(calculateReviewerCredibility({ ...reliable, accountStatus: 'disabled' })).toBe(0)
  })
  it('maps credibility levels', () => {
    expect(credibilityLevel(80)).toBe('Highly Reliable')
    expect(credibilityLevel(20)).toBe('Low Credibility')
  })
})
