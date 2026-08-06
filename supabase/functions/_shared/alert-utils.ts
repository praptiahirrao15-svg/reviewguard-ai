export const escapeHtml = (value: unknown) => String(value ?? '').replace(
  /[&<>'"]/g,
  character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]!,
)

export type ReviewAlertType = 'model_probability_threshold' | 'final_likely_fake' | 'low_trust_score' | 'suspicious_review_burst'
export function reviewAlertType(input: { modelProbability: number; finalLabel?: string | null; trustScore: number; recentRiskCount?: number }): ReviewAlertType | null {
  if (input.modelProbability >= 61) return 'model_probability_threshold'
  if (input.finalLabel === 'likely_fake') return 'final_likely_fake'
  if (input.trustScore < 40) return 'low_trust_score'
  if ((input.recentRiskCount || 0) >= 3) return 'suspicious_review_burst'
  return null
}
