import type { SimilarityMatch } from './similarity.ts'

export interface AnomalyHistoryItem {
  rating: number
  isVerifiedPurchase: boolean
  createdAt: string
  productId?: string
  category?: string | null
  modelPrediction?: string | null
  finalLabel?: string | null
  reviewerAccountAgeDays?: number
}

export interface AnomalyInput {
  now: string
  currentRating: number
  currentVerified: boolean
  currentProductId: string
  currentCategory?: string | null
  reviewerHistory: AnomalyHistoryItem[]
  productHistory: AnomalyHistoryItem[]
  matches: SimilarityMatch[]
  reviewerCredibility: number
  administratorOverrideCount: number
}

export interface AnomalySnapshot {
  reviewerReviewsLastHour: number
  reviewerReviewsLastDay: number
  reviewerExtremeRatingRatio: number
  reviewerUnverifiedRatio: number
  reviewerCrossProductDuplicateCount: number
  productReviewsLastHour: number
  productReviewsLastDay: number
  productRecentFiveStarRatio: number
  productRecentOneStarRatio: number
  productVerifiedRatio: number
  productRatingShift: number
  maximumSimilarityScore: number
  anomalyScore: number
  anomalySignals: Record<string, number | boolean>
}

const round = (value: number) => Math.round(value * 100) / 100
const ratio = (items: AnomalyHistoryItem[], predicate: (item: AnomalyHistoryItem) => boolean) => items.length ? items.filter(predicate).length / items.length * 100 : 0
const average = (items: AnomalyHistoryItem[]) => items.length ? items.reduce((sum, item) => sum + item.rating, 0) / items.length : 0

export function calculateAnomalySnapshot(input: AnomalyInput): AnomalySnapshot {
  const now = new Date(input.now).getTime()
  const hours = (item: AnomalyHistoryItem) => Math.max(0, (now - new Date(item.createdAt).getTime()) / 3_600_000)
  const reviewerHour = input.reviewerHistory.filter(item => hours(item) <= 1)
  const reviewerDay = input.reviewerHistory.filter(item => hours(item) <= 24)
  const productHour = input.productHistory.filter(item => hours(item) <= 1)
  const productDay = input.productHistory.filter(item => hours(item) <= 24)
  const historicalProduct = input.productHistory.filter(item => hours(item) > 24)
  const allReviewer = [{ rating: input.currentRating, isVerifiedPurchase: input.currentVerified, createdAt: input.now }, ...input.reviewerHistory]
  const allProduct = [{ rating: input.currentRating, isVerifiedPurchase: input.currentVerified, createdAt: input.now }, ...input.productHistory]
  const extremeRatio = ratio(allReviewer, item => item.rating === 1 || item.rating === 5)
  const unverifiedRatio = ratio(allReviewer, item => !item.isVerifiedPurchase)
  const recentProduct = [{ rating: input.currentRating, isVerifiedPurchase: input.currentVerified, createdAt: input.now }, ...productDay]
  const fiveStarRatio = ratio(recentProduct, item => item.rating === 5)
  const oneStarRatio = ratio(recentProduct, item => item.rating === 1)
  const verifiedRatio = ratio(allProduct, item => item.isVerifiedPurchase)
  const ratingShift = historicalProduct.length >= 3 && recentProduct.length >= 3 ? round(average(recentProduct) - average(historicalProduct)) : 0
  const maximumSimilarity = Math.max(0, ...input.matches.map(match => match.similarityScore))
  const crossProductDuplicates = input.matches.filter(match => !match.matchingEvidence.sameProduct && match.similarityScore >= 85).length
  const unrelatedRapid = new Set(reviewerDay.filter(item => item.category && item.category !== input.currentCategory).map(item => item.category)).size
  const confirmedFake = input.reviewerHistory.filter(item => item.finalLabel === 'likely_fake').length
  const newAccountConcentration = input.productHistory.length >= 5 ? ratio(input.productHistory, item => (item.reviewerAccountAgeDays ?? 999) < 30) : 0
  const suspiciousConcentration = input.productHistory.length >= 5 ? ratio(input.productHistory, item => ['suspicious', 'likely_fake'].includes(item.finalLabel || item.modelPrediction || '')) : 0
  const likelyFakeConcentration = input.productHistory.length >= 5 ? ratio(input.productHistory, item => (item.finalLabel || item.modelPrediction) === 'likely_fake') : 0
  const burstScore = Math.min(100, Math.max(Math.max(0, productHour.length - 3) * 20, Math.max(0, productDay.length - 10) * 7))
  const reviewerScore = Math.min(100, Math.max(0, reviewerHour.length - 1) * 25 + Math.max(0, reviewerDay.length - 4) * 8)
  // Three total reviews are the minimum; products with only one or two remain protected.
  const productSafeguard = input.productHistory.length >= 2
  const productPatternScore = productSafeguard ? Math.min(100, burstScore * .35 + Math.abs(ratingShift) * 18 + newAccountConcentration * .15 + suspiciousConcentration * .2) : 0
  const anomalyScore = round(Math.min(100,
    reviewerScore * .22 + Math.max(0, extremeRatio - 65) * .12 + Math.max(0, unverifiedRatio - 60) * .12 +
    crossProductDuplicates * 12 + unrelatedRapid * 5 + confirmedFake * 8 + input.administratorOverrideCount * 3 +
    Math.max(0, 50 - input.reviewerCredibility) * .12 + productPatternScore * .32 + maximumSimilarity * .12))
  return {
    reviewerReviewsLastHour: reviewerHour.length, reviewerReviewsLastDay: reviewerDay.length,
    reviewerExtremeRatingRatio: round(extremeRatio), reviewerUnverifiedRatio: round(unverifiedRatio),
    reviewerCrossProductDuplicateCount: crossProductDuplicates,
    productReviewsLastHour: productHour.length, productReviewsLastDay: productDay.length,
    productRecentFiveStarRatio: round(fiveStarRatio), productRecentOneStarRatio: round(oneStarRatio),
    productVerifiedRatio: round(verifiedRatio), productRatingShift: ratingShift,
    maximumSimilarityScore: round(maximumSimilarity), anomalyScore,
    anomalySignals: { unrelatedRapidCategoryCount: unrelatedRapid, confirmedFakeHistory: confirmedFake,
      administratorOverrideCount: input.administratorOverrideCount, newAccountReviewerConcentration: round(newAccountConcentration),
      suspiciousReviewConcentration: round(suspiciousConcentration), likelyFakeReviewConcentration: round(likelyFakeConcentration),
      minimumReviewSafeguardApplied: !productSafeguard,
      similarWordingConcentration: round(Math.min(100, input.matches.length / Math.max(input.productHistory.length + 1, 1) * 100)) },
  }
}
