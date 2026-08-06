import { describe, expect, it } from 'vitest'
import { calculateAnomalySnapshot, type AnomalyHistoryItem, type AnomalyInput } from '../../supabase/functions/_shared/anomaly.ts'

const now = '2026-08-06T12:00:00.000Z'
const history = (count: number, prefix = '11'): AnomalyHistoryItem[] => Array.from({ length: count }, (_, index) => ({ rating: 5, isVerifiedPurchase: false, createdAt: `2026-08-06T${prefix}:${String(50 - index).padStart(2, '0')}:00.000Z`, productId: `product-${index}`, category: `category-${index}` }))
const input = (overrides: Partial<AnomalyInput> = {}): AnomalyInput => ({ now, currentRating: 5, currentVerified: false, currentProductId: 'current', currentCategory: 'audio', reviewerHistory: [], productHistory: [], matches: [], reviewerCredibility: 80, administratorOverrideCount: 0, ...overrides })

describe('reviewer and product anomaly snapshots', () => {
  it('scores rapid reviewer activity deterministically', () => {
    const value = calculateAnomalySnapshot(input({ reviewerHistory: history(7) }))
    expect(value.reviewerReviewsLastHour).toBe(7)
    expect(value.anomalyScore).toBeGreaterThan(0)
    expect(value).toEqual(calculateAnomalySnapshot(input({ reviewerHistory: history(7) })))
  })

  it('detects product review bursts and rating shifts with sufficient history', () => {
    const recent = history(6)
    const older = Array.from({ length: 5 }, (_, index) => ({ rating: 1, isVerifiedPurchase: true, createdAt: `2026-07-${20 + index}T12:00:00.000Z` }))
    const value = calculateAnomalySnapshot(input({ productHistory: [...recent, ...older] }))
    expect(value.productReviewsLastHour).toBe(6)
    expect(value.productRatingShift).toBeGreaterThan(0)
  })

  it('applies minimum-review safeguards', () => {
    const value = calculateAnomalySnapshot(input({ productHistory: history(2) }))
    expect(value.anomalySignals.minimumReviewSafeguardApplied).toBe(true)
    expect(value.productRatingShift).toBe(0)
  })
})
