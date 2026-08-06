export interface CredibilityFactors {
  accountAgeScore: number
  verifiedPurchaseScore: number
  genuineHistoryScore: number
  reviewFrequencyScore: number
  reportHistoryScore: number
  confirmedFakeScore: number
  productDiversityScore: number
  helpfulnessScore: number
  profileCompletionScore: number
  accountStatus: 'active' | 'warned' | 'suspended' | 'disabled'
}

const clamp = (value: number) => Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0))
export function calculateReviewerCredibility(factors: CredibilityFactors) {
  const score = clamp(
    clamp(factors.accountAgeScore) * .15 + clamp(factors.verifiedPurchaseScore) * .15 +
    clamp(factors.genuineHistoryScore) * .20 + clamp(factors.reviewFrequencyScore) * .10 +
    clamp(factors.reportHistoryScore) * .10 + clamp(factors.confirmedFakeScore) * .15 +
    clamp(factors.productDiversityScore) * .05 + clamp(factors.helpfulnessScore) * .05 +
    clamp(factors.profileCompletionScore) * .05 - (factors.accountStatus === 'warned' ? 15 : 0)
  )
  return factors.accountStatus === 'disabled' ? 0 : factors.accountStatus === 'suspended' ? Math.min(20, score) : Math.round(score * 100) / 100
}

export const credibilityLevel = (score: number) => score >= 80 ? 'Highly Reliable' : score >= 60 ? 'Reliable' : score >= 40 ? 'Moderate' : score >= 20 ? 'Low Credibility' : 'High Risk'
