import { describe, expect, it } from 'vitest'
import { validateTrainingDataset, type TrainingRow } from '../../scripts/train-ml-pipeline'

function createRow(index: number, label: string): TrainingRow {
  return {
    reviewId: `review-${index}`,
    label,
    reviewTitle: `Review ${index}`,
    reviewText: `Text ${index}`,
    rating: 4,
    isVerifiedPurchase: true,
    reviewer_id: `reviewer-${index % 3}`,
    product_id: `product-${index % 2}`,
    review_length_score: 20 + index,
    repetition_score: 10 + index,
    promotional_language_score: index % 5,
    capitalization_score: 0,
    punctuation_score: 0,
    spam_link_score: 0,
    rating_sentiment_mismatch_score: 0,
    generic_language_score: 8 + index,
    product_relevance_score: 80,
    exact_duplicate_score: 0,
    near_duplicate_score: 0,
    review_frequency_score: 2,
    account_age_risk_score: 10,
    rating_extremity_score: 0,
    unverified_purchase_risk_score: 0,
    product_review_burst_score: 5,
    reviewer_credibility_score: 90,
    poor_text_quality_score: 15,
    cross_product_duplicate_score: 0,
    rating_manipulation_score: 0,
    abnormal_verified_ratio_score: 0,
    reviewer_reviews_last_hour: 0,
    reviewer_reviews_last_day: 0,
    product_reviews_last_hour: 0,
    product_reviews_last_day: 0,
    product_recent_five_star_ratio: 0,
    product_recent_one_star_ratio: 0,
    product_verified_ratio: 100,
    product_rating_shift: 0,
    maximum_similarity_score: 0,
    anomaly_score: 5,
  }
}

describe('real dataset training validation', () => {
  it('accepts a sufficiently sized independently labelled dataset', () => {
    const rows = Array.from({ length: 24 }, (_, index) => createRow(index, index % 2 === 0 ? 'genuine' : 'likely_fake'))
    const report = validateTrainingDataset(rows)
    expect(report.isValid).toBe(true)
    expect(report.errors).toEqual([])
    expect(report.summary.rowCount).toBe(24)
  })

  it('rejects leakage fields and invalid labels', () => {
    const rows = [createRow(1, 'genuine'), createRow(2, 'likely_fake')]
    rows[0].deterministic_prediction = 'likely_fake'
    const report = validateTrainingDataset(rows)
    expect(report.isValid).toBe(false)
    expect(report.errors.some((error) => error.includes('forbidden leakage field'))).toBe(true)
  })

  it('rejects small or imbalanced datasets and duplicate rows', () => {
    const rows = [createRow(1, 'genuine'), createRow(2, 'genuine'), createRow(3, 'likely_fake')]
    const report = validateTrainingDataset(rows)
    expect(report.isValid).toBe(false)
    expect(report.errors.some((error) => error.includes('Dataset size'))).toBe(true)
    expect(report.errors.some((error) => error.includes('Class balance'))).toBe(true)
  })
})
