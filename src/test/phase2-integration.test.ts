import { expect, it } from 'vitest'
import { calculateAnomalySnapshot } from '../../supabase/functions/_shared/anomaly.ts'
import { calculateReviewRisk } from '../../supabase/functions/_shared/classifier.ts'
import { extractReviewFeatures } from '../../supabase/functions/_shared/feature-extractor.ts'
import { buildSimilarityMatches, normalizeReviewText } from '../../supabase/functions/_shared/similarity.ts'

it('produces repeatable stored-signal classification for safe demonstration records', () => {
  const text = 'The battery lasted ten hours and the padded headphones stayed comfortable on my commute.'
  const matches = buildSimilarityMatches(
    { id: '10000000-0000-4000-8000-000000000001', productId: 'a', userId: 'u', normalizedText: normalizeReviewText(text) },
    [{ reviewId: '20000000-0000-4000-8000-000000000002', productId: 'b', userId: 'u', normalizedText: normalizeReviewText(text), databaseSimilarity: 100, sameProduct: false, sameReviewer: true }],
    { exact: 100, nearDuplicate: 85, templated: 70, matchLimit: 10 },
  )
  const anomaly = calculateAnomalySnapshot({ now: '2026-08-06T12:00:00Z', currentRating: 4, currentVerified: true, currentProductId: 'a', reviewerHistory: [], productHistory: [], matches, reviewerCredibility: 75, administratorOverrideCount: 0 })
  const features = extractReviewFeatures({ review: { text, title: 'Measured commute performance', rating: 4, isVerifiedPurchase: true, createdAt: '2026-08-06T12:00:00Z' }, product: { id: 'a', name: 'Transit Headphones', brand: 'Northstar' }, reviewer: { createdAt: '2024-01-01T00:00:00Z', credibilityScore: 75 }, reviewerHistory: [], productHistory: [], now: '2026-08-06T12:00:00Z' })
  features.exactDuplicateScore = 100
  features.crossProductDuplicateScore = anomaly.reviewerCrossProductDuplicateCount * 65
  const first = calculateReviewRisk(features)
  expect(first.classifierModelVersion).toBe('reviewguard-rules-v1.1.0')
  expect(first.modelPrediction).not.toBe('likely_fake')
  expect(first).toEqual(calculateReviewRisk(features))
})
