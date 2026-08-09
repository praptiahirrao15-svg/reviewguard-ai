import { describe, expect, it } from 'vitest'
import { buildMlPersistencePayload, inferMlClassification, validateMlArtifact } from '../../supabase/functions/_shared/ml-inference.ts'

describe('independent TypeScript ML inference', () => {
  it('produces probability, prediction, confidence, version, and contributions for a valid artifact', () => {
    const artifact = {
      modelType: 'logistic_regression',
      modelVersion: 'reviewguard-ml-v1',
      featureNames: ['rating', 'review_length_score'],
      coefficients: { rating: 0.2, review_length_score: 0.1 },
      intercept: 0,
      means: { rating: 4, review_length_score: 20 },
      standardDeviations: { rating: 1, review_length_score: 10 },
      classificationThreshold: 0.5,
    }
    const result = inferMlClassification(artifact, { rating: 5, review_length_score: 25 })
    expect(result).not.toBeNull()
    expect(result?.probability).toBeGreaterThanOrEqual(0)
    expect(result?.probability).toBeLessThanOrEqual(1)
    expect(['genuine', 'likely_fake']).toContain(result?.prediction)
    expect(result?.confidence).toBeGreaterThanOrEqual(0)
    expect(result?.confidence).toBeLessThanOrEqual(1)
    expect(result?.version).toBe('reviewguard-ml-v1')
    expect(result?.contributions).toHaveLength(2)
  })

  it('rejects invalid artifacts', () => {
    expect(validateMlArtifact({ modelType: 'logistic_regression' })).toBe(false)
  })

  it('rejects fixture artifacts for live inference', () => {
    const fixtureArtifact = {
      modelType: 'logistic_regression',
      modelVersion: 'fixture',
      featureNames: ['rating'],
      coefficients: { rating: 0.1 },
      intercept: 0,
      means: { rating: 4 },
      standardDeviations: { rating: 1 },
      classificationThreshold: 0.5,
      dataClassification: 'TEST/SMOKE DATA ONLY',
    }
    expect(validateMlArtifact(fixtureArtifact)).toBe(false)
  })

  it('builds null-safe persistence payloads when no inference is available', () => {
    expect(buildMlPersistencePayload(null)).toEqual({
      ml_model_prediction: null,
      ml_model_probability: null,
      ml_model_confidence: null,
      ml_model_version: null,
    })
  })
})
