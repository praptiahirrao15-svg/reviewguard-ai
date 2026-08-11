export type RiskSeverity = 'low' | 'medium' | 'high'

export interface RuleEvidence {
  name: string
  measuredValue: number
  threshold: number
  severity: RiskSeverity
  evidence: string
  riskContribution: number
}

export interface HistoricalReview {
  reviewText: string
  rating: number
  isVerifiedPurchase: boolean
  createdAt: string
  productId?: string
  userId?: string
}

export interface FeatureContext {
  review: { text: string; title: string; rating: number; isVerifiedPurchase: boolean; createdAt: string }
  product: { id: string; name: string; brand?: string; description?: string }
  reviewer: { createdAt: string; credibilityScore: number }
  reviewerHistory: HistoricalReview[]
  productHistory: HistoricalReview[]
  now?: string
}

export interface FeatureAnalysis {
  reviewLengthScore: number
  repetitionScore: number
  promotionalLanguageScore: number
  capitalizationScore: number
  punctuationScore: number
  spamLinkScore: number
  ratingSentimentMismatchScore: number
  genericLanguageScore: number
  productRelevanceScore: number
  exactDuplicateScore: number
  nearDuplicateScore: number
  reviewFrequencyScore: number
  accountAgeRiskScore: number
  ratingExtremityScore: number
  unverifiedPurchaseRiskScore: number
  productReviewBurstScore: number
  reviewerCredibilityScore: number
  poorTextQualityScore: number
  crossProductDuplicateScore: number
  ratingManipulationScore: number
  abnormalVerifiedRatioScore: number
  detectedRules: RuleEvidence[]
  extractedFeatures: Record<string, unknown>
  sentiment: 'positive' | 'neutral' | 'negative' | 'mixed'
}

export interface ReviewTextFeatures {
  reviewLengthScore: number
  repetitionScore: number
  promotionalLanguageScore: number
  capitalizationScore: number
  punctuationScore: number
  spamLinkScore: number
  genericLanguageScore: number
  poorTextQualityScore: number
}

const clamp = (value: number) => Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0))
const round = (value: number) => Math.round(clamp(value) * 100) / 100
const normalise = (value: string) => value.toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
const words = (value: string) => normalise(value).split(' ').filter(Boolean)
const excerpt = (value: string, maximum = 140) => value.replace(/\s+/g, ' ').trim().slice(0, maximum)
const hoursBetween = (later: number, earlier: string) => Math.max(0, (later - new Date(earlier).getTime()) / 3_600_000)

const positiveWords = new Set(['excellent', 'great', 'good', 'love', 'helpful', 'reliable', 'comfortable', 'fast', 'durable', 'satisfied', 'works', 'recommend'])
const negativeWords = new Set(['bad', 'poor', 'hate', 'broken', 'slow', 'uncomfortable', 'disappointed', 'failed', 'waste', 'refund', 'problem', 'terrible'])
const promotionalPhrases = ['buy now', 'must buy', 'best ever', 'life changing', 'limited offer', 'highly recommend to everyone', 'five stars guaranteed', 'perfect product', '100% recommend', 'unbeatable']
const genericPhrases = ['very good product', 'nice product', 'awesome product', 'best product', 'highly recommended', 'worth every penny', 'good quality', 'must have']
const stopWords = new Set(['the', 'and', 'for', 'with', 'this', 'that', 'from', 'have', 'was', 'are', 'but', 'not', 'you', 'your', 'product'])

function sentimentFor(tokens: string[]): FeatureAnalysis['sentiment'] {
  const positive = tokens.filter(token => positiveWords.has(token)).length
  const negative = tokens.filter(token => negativeWords.has(token)).length
  if (positive && negative) return 'mixed'
  if (positive > negative) return 'positive'
  if (negative > positive) return 'negative'
  return 'neutral'
}

function jaccard(left: string, right: string) {
  const a = new Set(words(left).filter(word => word.length > 2))
  const b = new Set(words(right).filter(word => word.length > 2))
  if (!a.size || !b.size) return 0
  const intersection = [...a].filter(word => b.has(word)).length
  return intersection / new Set([...a, ...b]).size
}

function repeatedPhraseRatio(tokens: string[]) {
  if (tokens.length < 6) return 0
  const phrases = tokens.slice(0, -2).map((_, index) => tokens.slice(index, index + 3).join(' '))
  return 1 - new Set(phrases).size / Math.max(phrases.length, 1)
}

export function extractReviewTextFeatures(review: { text: string; title?: string }): ReviewTextFeatures {
  const text = `${review.title || ''}. ${review.text}`.trim()
  const tokens = words(text)
  const normalisedText = normalise(review.text)
  const uniqueRatio = new Set(tokens).size / Math.max(tokens.length, 1)
  const repeatedWordRatio = 1 - uniqueRatio
  const phraseRepeatRatio = repeatedPhraseRatio(tokens)
  const repetitionScore = round(Math.max(repeatedWordRatio * 180, phraseRepeatRatio * 250))
  const promotionalHits = promotionalPhrases.filter(phrase => normalisedText.includes(phrase))
  const promotionalLanguageScore = round(Math.min(100, promotionalHits.length * 35))
  const letters = [...text].filter(character => /[a-z]/i.test(character))
  const capitals = letters.filter(character => /[A-Z]/.test(character)).length
  const capitalizationScore = round(letters.length < 10 ? 0 : Math.max(0, (capitals / letters.length - .22) * 220))
  const punctuationRuns = text.match(/[!?]{2,}/g) || []
  const punctuationScore = round(Math.min(100, punctuationRuns.join('').length * 13))
  const links = text.match(/(?:https?:\/\/|www\.)\S+/gi) || []
  const spamLinkScore = round(Math.min(100, links.length * 70))
  const genericHits = genericPhrases.filter(phrase => normalisedText.includes(phrase))
  const genericLanguageScore = round(Math.min(100, genericHits.length * 32 + (tokens.length < 12 ? 15 : 0)))
  const reviewLengthScore = round(tokens.length < 6 ? 90 : tokens.length < 10 ? 65 : tokens.length < 18 ? 30 : 0)
  const poorTextQualityScore = round(Math.min(100, reviewLengthScore * .55 + genericLanguageScore * .25 + repetitionScore * .2))

  return {
    reviewLengthScore, repetitionScore, promotionalLanguageScore, capitalizationScore,
    punctuationScore, spamLinkScore, genericLanguageScore, poorTextQualityScore,
  }
}

export function extractReviewFeatures(context: FeatureContext): FeatureAnalysis {
  const now = new Date(context.now || new Date().toISOString()).getTime()
  const text = `${context.review.title}. ${context.review.text}`.trim()
  const tokens = words(text)
  const normalisedText = normalise(context.review.text)
  const uniqueRatio = new Set(tokens).size / Math.max(tokens.length, 1)
  const repeatedWordRatio = 1 - uniqueRatio
  const phraseRepeatRatio = repeatedPhraseRatio(tokens)
  const {
    reviewLengthScore, repetitionScore, promotionalLanguageScore, capitalizationScore,
    punctuationScore, spamLinkScore, genericLanguageScore, poorTextQualityScore,
  } = extractReviewTextFeatures(context.review)
  const promotionalHits = promotionalPhrases.filter(phrase => normalisedText.includes(phrase))
  const letters = [...text].filter(character => /[a-z]/i.test(character))
  const capitals = letters.filter(character => /[A-Z]/.test(character)).length
  const punctuationRuns = text.match(/[!?]{2,}/g) || []
  const links = text.match(/(?:https?:\/\/|www\.)\S+/gi) || []
  const sentiment = sentimentFor(tokens)
  const mismatch = (context.review.rating >= 4 && sentiment === 'negative') || (context.review.rating <= 2 && sentiment === 'positive')
  const ratingSentimentMismatchScore = mismatch ? 100 : sentiment === 'mixed' && (context.review.rating === 1 || context.review.rating === 5) ? 45 : 0
  const genericHits = genericPhrases.filter(phrase => normalisedText.includes(phrase))
  const productTerms = words(`${context.product.name} ${context.product.brand || ''} ${context.product.description || ''}`)
    .filter(word => word.length > 3 && !stopWords.has(word))
  const relevantTerms = [...new Set(productTerms)].filter(term => normalisedText.includes(term))
  const specificityTerms = tokens.filter(token => /\d/.test(token) || token.length >= 9)
  const productRelevanceScore = round(Math.min(100, relevantTerms.length * 22 + Math.min(specificityTerms.length * 5, 25) + (tokens.length >= 18 ? 15 : 0)))

  const allComparisons = [...context.reviewerHistory, ...context.productHistory]
  const exactMatches = allComparisons.filter(item => normalise(item.reviewText) === normalisedText && normalisedText.length > 0)
  const exactDuplicateScore = exactMatches.length ? 100 : 0
  const nearSimilarity = allComparisons.reduce((maximum, item) => Math.max(maximum, jaccard(context.review.text, item.reviewText)), 0)
  const nearDuplicateScore = round(nearSimilarity >= .9 ? 100 : nearSimilarity >= .75 ? 75 : nearSimilarity >= .6 ? 45 : 0)
  const crossProductMatches = context.reviewerHistory.filter(item => item.productId && item.productId !== context.product.id && (normalise(item.reviewText) === normalisedText || jaccard(context.review.text, item.reviewText) >= .82))
  const crossProductDuplicateScore = round(Math.min(100, crossProductMatches.length * 70))

  const reviewerLastHour = context.reviewerHistory.filter(item => hoursBetween(now, item.createdAt) <= 1).length
  const reviewerLastDay = context.reviewerHistory.filter(item => hoursBetween(now, item.createdAt) <= 24).length
  const reviewFrequencyScore = round(Math.max(Math.min(100, Math.max(0, reviewerLastHour - 1) * 35), Math.min(100, Math.max(0, reviewerLastDay - 4) * 12)))
  const accountAgeDays = hoursBetween(now, context.reviewer.createdAt) / 24
  const accountAgeRiskScore = round(accountAgeDays < 1 ? 100 : accountAgeDays < 7 ? 70 : accountAgeDays < 30 ? 35 : 0)
  const ratings = context.reviewerHistory.map(item => item.rating)
  const oneStarRatio = ratings.filter(rating => rating === 1).length / Math.max(ratings.length, 1)
  const fiveStarRatio = ratings.filter(rating => rating === 5).length / Math.max(ratings.length, 1)
  const ratingExtremityScore = ratings.length < 3 ? 0 : round(Math.max(oneStarRatio, fiveStarRatio) > .9 ? 90 : Math.max(oneStarRatio, fiveStarRatio) > .75 ? 55 : 0)
  const unverifiedRatio = context.reviewerHistory.filter(item => !item.isVerifiedPurchase).length / Math.max(context.reviewerHistory.length, 1)
  const unverifiedPurchaseRiskScore = context.review.isVerifiedPurchase ? 0 : round(context.reviewerHistory.length >= 3 && unverifiedRatio > .8 ? 80 : 45)

  const productLastHour = context.productHistory.filter(item => hoursBetween(now, item.createdAt) <= 1).length
  const productLastDay = context.productHistory.filter(item => hoursBetween(now, item.createdAt) <= 24).length
  const productReviewBurstScore = round(Math.max(Math.min(100, Math.max(0, productLastHour - 3) * 22), Math.min(100, Math.max(0, productLastDay - 10) * 7)))
  const recentProduct = context.productHistory.filter(item => hoursBetween(now, item.createdAt) <= 24)
  const recentExtremeRatio = recentProduct.filter(item => item.rating === context.review.rating && (item.rating === 1 || item.rating === 5)).length / Math.max(recentProduct.length, 1)
  const historicalAverage = context.productHistory.reduce((sum, item) => sum + item.rating, 0) / Math.max(context.productHistory.length, 1)
  const recentAverage = recentProduct.reduce((sum, item) => sum + item.rating, 0) / Math.max(recentProduct.length, 1)
  const ratingManipulationScore = round(recentProduct.length >= 4 ? Math.max(recentExtremeRatio > .8 ? 75 : 0, Math.abs(recentAverage - historicalAverage) * 22) : 0)
  const productUnverifiedRatio = context.productHistory.filter(item => !item.isVerifiedPurchase).length / Math.max(context.productHistory.length, 1)
  const abnormalVerifiedRatioScore = round(context.productHistory.length >= 5 && productUnverifiedRatio > .8 ? 75 : 0)

  const values: Array<[string, number, number, string]> = [
    ['Very limited review detail', reviewLengthScore, 60, `${tokens.length} words`],
    ['Repeated wording', repetitionScore, 45, `${Math.round(Math.max(repeatedWordRatio, phraseRepeatRatio) * 100)}% repetition`],
    ['Promotional wording', promotionalLanguageScore, 30, promotionalHits.join(', ') || 'No matched promotional phrase'],
    ['Excessive capitalisation', capitalizationScore, 40, `${Math.round(capitals / Math.max(letters.length, 1) * 100)}% uppercase letters`],
    ['Excessive punctuation', punctuationScore, 35, `${punctuationRuns.length} repeated punctuation runs`],
    ['Spam link pattern', spamLinkScore, 50, `${links.length} external links`],
    ['Rating and sentiment mismatch', ratingSentimentMismatchScore, 50, `${context.review.rating}/5 rating with ${sentiment} wording`],
    ['Generic language', genericLanguageScore, 45, genericHits.join(', ') || `${tokens.length} words with limited specificity`],
    ['Exact duplicate', exactDuplicateScore, 90, `${exactMatches.length} exact matching review(s)`],
    ['Near duplicate', nearDuplicateScore, 60, `${Math.round(nearSimilarity * 100)}% maximum token similarity`],
    ['Rapid review frequency', reviewFrequencyScore, 45, `${reviewerLastHour} in one hour; ${reviewerLastDay} in one day`],
    ['New account pattern', accountAgeRiskScore, 60, `${Math.round(accountAgeDays)} day account age`],
    ['Extreme rating history', ratingExtremityScore, 50, `${Math.round(Math.max(oneStarRatio, fiveStarRatio) * 100)}% dominant extreme rating`],
    ['Unverified purchase pattern', unverifiedPurchaseRiskScore, 60, context.review.isVerifiedPurchase ? 'Valid purchase linked' : `${Math.round(unverifiedRatio * 100)}% prior reviews unverified`],
    ['Product review burst', productReviewBurstScore, 45, `${productLastHour} in one hour; ${productLastDay} in one day`],
  ]
  const detectedRules = values.filter(([, value, threshold]) => value >= threshold).map(([name, value, threshold, evidence]) => ({
    name, measuredValue: round(value), threshold, severity: value >= 80 ? 'high' as const : value >= 55 ? 'medium' as const : 'low' as const,
    evidence: excerpt(evidence), riskContribution: round(value / 100),
  }))

  return {
    reviewLengthScore, repetitionScore, promotionalLanguageScore, capitalizationScore, punctuationScore,
    spamLinkScore, ratingSentimentMismatchScore, genericLanguageScore, productRelevanceScore,
    exactDuplicateScore, nearDuplicateScore, reviewFrequencyScore, accountAgeRiskScore,
    ratingExtremityScore, unverifiedPurchaseRiskScore, productReviewBurstScore,
    reviewerCredibilityScore: round(context.reviewer.credibilityScore), poorTextQualityScore,
    crossProductDuplicateScore, ratingManipulationScore, abnormalVerifiedRatioScore, detectedRules, sentiment,
    extractedFeatures: {
      wordCount: tokens.length, repeatedWordRatio: round(repeatedWordRatio * 100), repeatedPhraseRatio: round(phraseRepeatRatio * 100),
      promotionalMatches: promotionalHits, genericMatches: genericHits, matchedProductTerms: relevantTerms.slice(0, 12),
      maximumSimilarity: round(nearSimilarity * 100), exactMatchCount: exactMatches.length,
      crossProductMatchCount: crossProductMatches.length, reviewerReviewsLastHour: reviewerLastHour,
      reviewerReviewsLastDay: reviewerLastDay, accountAgeDays: round(accountAgeDays), oneStarRatio: round(oneStarRatio * 100),
      fiveStarRatio: round(fiveStarRatio * 100), reviewerUnverifiedRatio: round(unverifiedRatio * 100),
      productReviewsLastHour: productLastHour, productReviewsLastDay: productLastDay,
      recentExtremeRatingRatio: round(recentExtremeRatio * 100), recentRatingAverage: round(recentAverage * 20) / 20,
      historicalRatingAverage: round(historicalAverage * 20) / 20, productUnverifiedRatio: round(productUnverifiedRatio * 100),
    },
  }
}
