import { describe, expect, it } from 'vitest'
import { calculateTrustScore, clampScore, genuineReviewScore, ratingConsistencyScore, reviewQualityScore, reviewerCredibilityScore, sellerReliabilityScore, trustLevel, verifiedPurchaseScore } from './calculate'

describe('Phase 1 six-component trust score', () => {
  it('maps every required trust level boundary', () => {
    expect(trustLevel(80)).toBe('Highly Trusted')
    expect(trustLevel(60)).toBe('Trusted')
    expect(trustLevel(40)).toBe('Moderate Risk')
    expect(trustLevel(20)).toBe('Suspicious')
    expect(trustLevel(0)).toBe('High Risk')
  })

  it('uses exactly the required 25/25/15/15/10/10 formula', () => {
    const result = calculateTrustScore({ verifiedPurchaseScore: 80, genuineReviewScore: 60, ratingConsistencyScore: 70, reviewerCredibilityScore: 90, reviewQualityScore: 50, sellerReliabilityScore: 40 })
    expect(result.score).toBe(68)
    expect(result.level).toBe('Trusted')
  })

  it('clamps every component and the final score', () => {
    const result = calculateTrustScore({ verifiedPurchaseScore: 500, genuineReviewScore: 500, ratingConsistencyScore: 500, reviewerCredibilityScore: 500, reviewQualityScore: 500, sellerReliabilityScore: 500 })
    expect(result.score).toBe(100)
    expect(clampScore(-5)).toBe(0)
  })

  it('calculates verified purchase percentage with a neutral empty state', () => {
    expect(verifiedPurchaseScore(3, 4)).toBe(75)
    expect(verifiedPurchaseScore(0, 0)).toBe(50)
  })

  it('uses administrator/model label contributions of 100, 50, and 0', () => {
    expect(genuineReviewScore(['genuine', 'suspicious', 'likely_fake'])).toBe(50)
  })

  it('allows normal rating disagreement without a severe penalty', () => {
    expect(ratingConsistencyScore([5, 4, 3, 2, 1])).toBeGreaterThanOrEqual(60)
  })

  it('averages credibility and review quality and gives a neutral new-seller value', () => {
    expect(reviewerCredibilityScore([80, 60])).toBe(70)
    expect(reviewQualityScore([90, 70])).toBe(80)
    expect(sellerReliabilityScore(null)).toBe(50)
  })
})
