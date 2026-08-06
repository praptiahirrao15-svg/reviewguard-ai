export interface TrustComponents {
  verifiedPurchaseScore: number
  genuineReviewScore: number
  ratingConsistencyScore: number
  reviewerCredibilityScore: number
  reviewQualityScore: number
  sellerReliabilityScore: number
}

export type TrustLevel = 'Highly Trusted' | 'Trusted' | 'Moderate Risk' | 'Suspicious' | 'High Risk'
export const clampScore = (score: number) => Math.min(100, Math.max(0, Number.isFinite(score) ? score : 0))
export const trustLevel = (score: number): TrustLevel => score >= 80 ? 'Highly Trusted' : score >= 60 ? 'Trusted' : score >= 40 ? 'Moderate Risk' : score >= 20 ? 'Suspicious' : 'High Risk'

export function calculateTrustScore(input: TrustComponents) {
  const components: TrustComponents = {
    verifiedPurchaseScore: clampScore(input.verifiedPurchaseScore),
    genuineReviewScore: clampScore(input.genuineReviewScore),
    ratingConsistencyScore: clampScore(input.ratingConsistencyScore),
    reviewerCredibilityScore: clampScore(input.reviewerCredibilityScore),
    reviewQualityScore: clampScore(input.reviewQualityScore),
    sellerReliabilityScore: clampScore(input.sellerReliabilityScore),
  }
  const raw = components.verifiedPurchaseScore * .25 + components.genuineReviewScore * .25 +
    components.ratingConsistencyScore * .15 + components.reviewerCredibilityScore * .15 +
    components.reviewQualityScore * .10 + components.sellerReliabilityScore * .10
  const score = Math.round(clampScore(raw) * 100) / 100
  return { score, level: trustLevel(score), components }
}

export const verifiedPurchaseScore = (verified: number, total: number) => total <= 0 ? 50 : clampScore(verified / total * 100)
export const genuineReviewScore = (labels: Array<'genuine' | 'suspicious' | 'likely_fake' | 'under_review' | null>) => labels.length
  ? labels.reduce((sum, label) => sum + (label === 'genuine' ? 100 : label === 'suspicious' || label === 'under_review' ? 50 : 0), 0) / labels.length : 50
export const reviewerCredibilityScore = (scores: number[]) => scores.length ? scores.reduce((sum, value) => sum + clampScore(value), 0) / scores.length : 50
export const reviewQualityScore = (qualityScores: number[]) => qualityScores.length ? qualityScores.reduce((sum, value) => sum + clampScore(value), 0) / qualityScores.length : 50
export const sellerReliabilityScore = (score?: number | null) => score == null ? 50 : clampScore(score)

export function ratingConsistencyScore(ratings: number[], sentimentMismatchScores: number[] = [], recentAverage?: number, historicalAverage?: number) {
  if (!ratings.length) return 50
  const mean = ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length
  const standardDeviation = Math.sqrt(ratings.reduce((sum, rating) => sum + (rating - mean) ** 2, 0) / ratings.length)
  const distribution = Math.max(60, 100 - standardDeviation * 15)
  const sentimentAlignment = sentimentMismatchScores.length ? 100 - sentimentMismatchScores.reduce((sum, value) => sum + clampScore(value), 0) / sentimentMismatchScores.length : 75
  const recentConsistency = recentAverage == null || historicalAverage == null ? 75 : Math.max(50, 100 - Math.abs(recentAverage - historicalAverage) * 12.5)
  return clampScore(distribution * .60 + sentimentAlignment * .25 + recentConsistency * .15)
}
