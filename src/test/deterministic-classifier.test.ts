import { describe, expect, it } from 'vitest'
import { calculateReviewRisk, DEFAULT_CLASSIFIER_SETTINGS, DEFAULT_RULE_WEIGHTS } from '../../supabase/functions/_shared/classifier.ts'
import { extractReviewFeatures, type FeatureAnalysis, type FeatureContext } from '../../supabase/functions/_shared/feature-extractor.ts'

const NOW = '2026-08-05T12:00:00.000Z'
const detailedPositive = 'I used these wireless headphones during three 90-minute train journeys. The battery dropped from 100 to 72 percent, the ear cushions remained comfortable, and Bluetooth reconnected quickly after each stop.'

function context(overrides: Partial<FeatureContext> = {}): FeatureContext {
  return {
    review: { text: detailedPositive, title: 'Reliable on daily train journeys', rating: 4, isVerifiedPurchase: true, createdAt: NOW },
    product: { id: 'product-1', name: 'Northstar Wireless Headphones', brand: 'Northstar', description: 'Bluetooth headphones with padded ear cushions and long battery life' },
    reviewer: { createdAt: '2024-01-01T00:00:00.000Z', credibilityScore: 82 },
    reviewerHistory: [], productHistory: [], now: NOW, ...overrides,
  }
}

function zeroFeatures(): FeatureAnalysis {
  return {
    reviewLengthScore: 0, repetitionScore: 0, promotionalLanguageScore: 0, capitalizationScore: 0,
    punctuationScore: 0, spamLinkScore: 0, ratingSentimentMismatchScore: 0, genericLanguageScore: 0,
    productRelevanceScore: 100, exactDuplicateScore: 0, nearDuplicateScore: 0, reviewFrequencyScore: 0,
    accountAgeRiskScore: 0, ratingExtremityScore: 0, unverifiedPurchaseRiskScore: 0,
    productReviewBurstScore: 0, reviewerCredibilityScore: 100, poorTextQualityScore: 0,
    crossProductDuplicateScore: 0, ratingManipulationScore: 0, abnormalVerifiedRatioScore: 0,
    detectedRules: [], extractedFeatures: {}, sentiment: 'neutral',
  }
}

describe('deterministic feature extraction and classification', () => {
  it('classifies a detailed product-specific verified review as genuine', () => {
    const result = calculateReviewRisk(extractReviewFeatures(context()))
    expect(result.modelPrediction).toBe('genuine')
    expect(result.modelProbability).toBeLessThanOrEqual(30)
  })

  it('does not treat a detailed negative review as fake', () => {
    const features = extractReviewFeatures(context({ review: { text: 'After two weeks, the left ear cushion split and Bluetooth failed three times on my laptop. Battery life was acceptable, but the repeated connection problem made this disappointing.', title: 'Connection failed repeatedly', rating: 2, isVerifiedPurchase: true, createdAt: NOW } }))
    expect(features.sentiment).toBe('negative')
    expect(calculateReviewRisk(features).modelPrediction).toBe('genuine')
  })

  it('measures a rating and sentiment contradiction', () => {
    const features = extractReviewFeatures(context({ review: { text: 'The headphones were broken, uncomfortable, slow to connect, and a terrible waste. I requested a refund after one day.', title: 'Terrible experience', rating: 5, isVerifiedPurchase: true, createdAt: NOW } }))
    expect(features.ratingSentimentMismatchScore).toBe(100)
    expect(calculateReviewRisk(features).featureContributions.find(item => item.key === 'ratingSentimentMismatch')?.contribution).toBe(7)
  })

  it('raises risk for promotional duplicated text using multiple measurable signals', () => {
    const text = 'BEST PRODUCT!!! Buy now at https://spam.example/deal must buy best ever perfect product 100% recommend BEST PRODUCT!!!'
    const duplicate = { reviewText: text, rating: 5, isVerifiedPurchase: false, createdAt: '2026-08-05T11:45:00.000Z', productId: 'product-2' }
    const features = extractReviewFeatures(context({
      review: { text, title: 'MUST BUY NOW!!!', rating: 5, isVerifiedPurchase: false, createdAt: NOW },
      reviewer: { createdAt: '2026-08-05T11:30:00.000Z', credibilityScore: 20 },
      reviewerHistory: [duplicate, duplicate, duplicate, duplicate], productHistory: [duplicate, duplicate, duplicate, duplicate, duplicate],
    }))
    const result = calculateReviewRisk(features)
    expect(result.modelProbability).toBeGreaterThan(30)
    expect(result.detectedSignals.length).toBeGreaterThan(3)
  })

  it('captures rapid review activity without treating it alone as proof', () => {
    const rapidHistory = Array.from({ length: 6 }, (_, index) => ({ reviewText: `Specific review ${index} with different measured details`, rating: 3, isVerifiedPurchase: true, createdAt: `2026-08-05T11:${50 - index}:00.000Z`, productId: `product-${index + 2}` }))
    const features = extractReviewFeatures(context({ reviewerHistory: rapidHistory }))
    const result = calculateReviewRisk(features)
    expect(features.reviewFrequencyScore).toBeGreaterThan(0)
    expect(result.featureContributions.find(item => item.key === 'rapidFrequency')?.contribution).toBeGreaterThan(0)
    expect(result.modelPrediction).toBe('genuine')
  })

  it('does not classify an unverified purchase as fake on that fact alone', () => {
    const features = extractReviewFeatures(context({ review: { text: detailedPositive, title: 'Reliable on daily train journeys', rating: 4, isVerifiedPurchase: false, createdAt: NOW } }))
    expect(features.unverifiedPurchaseRiskScore).toBeGreaterThan(0)
    expect(calculateReviewRisk(features).modelPrediction).toBe('genuine')
  })

  it('does not classify a review as likely fake from similarity alone', () => {
    const features = zeroFeatures()
    features.exactDuplicateScore = 100
    features.nearDuplicateScore = 100
    features.crossProductDuplicateScore = 100
    const weights = Object.fromEntries(Object.keys(DEFAULT_RULE_WEIGHTS).map(key => [key, 0]))
    weights.duplicateSimilarity = 90
    weights.crossProductDuplicates = 10
    expect(calculateReviewRisk(features, { ...DEFAULT_CLASSIFIER_SETTINGS, ruleWeights: weights }).modelPrediction).toBe('suspicious')
  })

  it('honours exact integer threshold boundaries', () => {
    const weights = Object.fromEntries(Object.keys(DEFAULT_RULE_WEIGHTS).map(key => [key, 0]))
    weights.promotionalLanguage = 100
    const features = zeroFeatures()
    features.promotionalLanguageScore = 30
    expect(calculateReviewRisk(features, { ...DEFAULT_CLASSIFIER_SETTINGS, ruleWeights: weights }).modelPrediction).toBe('genuine')
    features.promotionalLanguageScore = 31
    expect(calculateReviewRisk(features, { ...DEFAULT_CLASSIFIER_SETTINGS, ruleWeights: weights }).modelPrediction).toBe('suspicious')
    features.promotionalLanguageScore = 61
    expect(calculateReviewRisk(features, { ...DEFAULT_CLASSIFIER_SETTINGS, ruleWeights: weights }).modelPrediction).toBe('likely_fake')
  })

  it('clamps probability and accepts administrator-configurable thresholds', () => {
    const features = zeroFeatures()
    Object.assign(features, { promotionalLanguageScore: 999, genericLanguageScore: 999, repetitionScore: 999, spamLinkScore: 999, exactDuplicateScore: 999 })
    expect(calculateReviewRisk(features).modelProbability).toBeLessThanOrEqual(100)
    const weights = Object.fromEntries(Object.keys(DEFAULT_RULE_WEIGHTS).map(key => [key, 0]))
    weights.promotionalLanguage = 100
    features.promotionalLanguageScore = 35
    expect(calculateReviewRisk(features, { genuineMaxProbability: 40, suspiciousMaxProbability: 70, likelyFakeMinProbability: 71, ruleWeights: weights }).modelPrediction).toBe('genuine')
  })

  it('returns identical results for identical inputs', () => {
    const features = extractReviewFeatures(context())
    expect(calculateReviewRisk(features)).toEqual(calculateReviewRisk(features))
  })
})
