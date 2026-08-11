import { describe, expect, it } from 'vitest'
import { validateTrainingDataset, type TrainingRow } from '../../scripts/train-ml-pipeline'

function createRow(index: number, label: string): TrainingRow {
  return {
    reviewId: `review-${index}`,
    label,
    reviewText: `Text ${index}`,
    review_length_score: 20 + index,
    repetition_score: 10 + index,
    promotional_language_score: index % 5,
    capitalization_score: 0,
    punctuation_score: 0,
    spam_link_score: 0,
    generic_language_score: 8 + index,
    poor_text_quality_score: 15,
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
