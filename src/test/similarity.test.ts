import { describe, expect, it } from 'vitest'
import { buildSimilarityMatches, containsSpamLink, hashNormalizedReview, localSimilarityEvidence, normalizeReviewText } from '../../supabase/functions/_shared/similarity.ts'

const thresholds = { exact: 100, nearDuplicate: 85, templated: 70, matchLimit: 3 }
const source = { id: '10000000-0000-4000-8000-000000000001', productId: 'product-a', userId: 'user-a', normalizedText: normalizeReviewText('The battery lasted ten hours and the padded headphones stayed comfortable.') }
const candidate = (text: string, overrides = {}) => ({ reviewId: '20000000-0000-4000-8000-000000000002', productId: 'product-a', userId: 'user-b', normalizedText: normalizeReviewText(text), databaseSimilarity: localSimilarityEvidence(source.normalizedText, text).trigramSimilarity, sameProduct: true, sameReviewer: false, ...overrides })

describe('deterministic review similarity', () => {
  it.each([
    ['CASE Differences', 'case differences'],
    ['extra    spaces', 'extra spaces'],
    ['Useful!!! product...', 'useful! product.'],
    ['“Quoted”—review…', '"quoted"-review.'],
  ])('normalizes comparison-only formatting', (left, right) => expect(normalizeReviewText(left)).toBe(normalizeReviewText(right)))

  it('removes URLs while preserving a separate link signal', () => {
    expect(normalizeReviewText('Details at https://example.test/deal are useful')).toBe('details at are useful')
    expect(containsSpamLink('Details at https://example.test/deal')).toBe(true)
  })

  it('preserves negative and meaningful product terms', () => expect(normalizeReviewText('Battery is NOT reliable')).toBe('battery is not reliable'))

  it('creates a stable SHA-256 hash from normalized text', async () => {
    expect(await hashNormalizedReview('Same   TEXT!!!')).toBe(await hashNormalizedReview('same text!'))
    expect(await hashNormalizedReview('Same text')).toHaveLength(64)
  })

  it('stores exact and cross-product duplicate pairs in stable order', () => {
    const exact = buildSimilarityMatches(source, [candidate(source.normalizedText, { productId: 'product-b', sameProduct: false, sameReviewer: true })], thresholds)[0]
    expect(exact.matchType).toBe('exact')
    expect(exact.similarityScore).toBe(100)
    expect(exact.sourceReviewId < exact.matchedReviewId).toBe(true)
  })

  it('detects small wording changes without treating shared common words as duplicates', () => {
    const near = candidate('The padded headphones stayed comfortable and their battery lasted about ten hours.', { databaseSimilarity: 89 })
    const generic = candidate('This product has good quality and works as expected.', { databaseSimilarity: 32 })
    expect(buildSimilarityMatches(source, [near], thresholds)[0]?.matchType).toBe('near_duplicate')
    expect(buildSimilarityMatches(source, [generic], thresholds)).toEqual([])
  })

  it('honours threshold boundaries and candidate match limits', () => {
    const candidates = [69.99, 70, 85, 100].map((score, index) => candidate(`candidate wording ${index}`, { reviewId: `20000000-0000-4000-8000-00000000000${index}`, databaseSimilarity: score }))
    const matches = buildSimilarityMatches(source, candidates, thresholds)
    expect(matches).toHaveLength(3)
    expect(matches.map(match => match.similarityScore)).toEqual([100, 85, 70])
  })
})
