import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildMlPersistencePayload,
  inferMlClassification,
  parseMlArtifactJson,
  validateMlArtifact,
} from '../../supabase/functions/_shared/ml-inference.ts'

const APPROVED_FEATURES = [
  'review_length_score',
  'repetition_score',
  'promotional_language_score',
  'capitalization_score',
  'punctuation_score',
  'spam_link_score',
  'generic_language_score',
  'poor_text_quality_score',
]

describe('independent TypeScript ML inference', () => {
  it('supports numeric logistic-regression artifacts', () => {
    const artifact = {
      modelType: 'logistic_regression',
      modelVersion: 'reviewguard-ml-v1',
      featureNames: ['review_length_score'],
      coefficients: { review_length_score: 0.1 },
      intercept: 0,
      means: { review_length_score: 20 },
      standardDeviations: { review_length_score: 10 },
      classificationThreshold: 0.5,
    }

    const result = inferMlClassification(artifact, { review_length_score: 25 })
    expect(result).not.toBeNull()
    expect(result?.probability).toBeGreaterThanOrEqual(0)
    expect(result?.probability).toBeLessThanOrEqual(1)
    expect(['genuine', 'likely_fake']).toContain(result?.prediction)
    expect(result?.version).toBe('reviewguard-ml-v1')
    expect(result?.contributions).toHaveLength(1)
  })

  it('rejects invalid and fixture artifacts', () => {
    expect(validateMlArtifact({ modelType: 'logistic_regression' })).toBe(false)
    expect(validateMlArtifact({
      modelType: 'logistic_regression',
      modelVersion: 'fixture',
      featureNames: ['review_length_score'],
      coefficients: { review_length_score: 0.1 },
      intercept: 0,
      means: { review_length_score: 20 },
      standardDeviations: { review_length_score: 10 },
      classificationThreshold: 0.5,
      dataClassification: 'TEST/SMOKE DATA ONLY',
    })).toBe(false)
  })

  it('builds null-safe persistence payloads', () => {
    expect(buildMlPersistencePayload(null)).toEqual({
      ml_model_prediction: null,
      ml_model_probability: null,
      ml_model_confidence: null,
      ml_model_version: null,
    })
  })

  it('loads the real OTT eight-feature model artifact', () => {
    const artifactPath = path.resolve('artifacts/reviewguard-ott-text-features-logreg-v1.json')
    const artifact = parseMlArtifactJson(readFileSync(artifactPath, 'utf8'))

    expect(artifact).not.toBeNull()
    expect(artifact?.modelType).toBe('logistic_regression')
    expect(artifact?.modelVersion).toBe('reviewguard-ott-text-features-logreg-v1.0.0')
    expect(artifact?.dataClassification).toBe('INDEPENDENT PUBLIC LABELLED DATASET')
    expect(artifact?.trainingDataType).toBe('independent_public_dataset')
    if (artifact?.modelType === 'logistic_regression') {
      expect(artifact.featureNames).toEqual(APPROVED_FEATURES)
    }
  })

  it('matches every artifact feature to live buildIndependentMlFeatureMap output', () => {
    const artifact = JSON.parse(readFileSync(
      path.resolve('artifacts/reviewguard-ott-text-features-logreg-v1.json'),
      'utf8',
    )) as { featureNames: string[] }
    const analyzeReviewSource = readFileSync(
      path.resolve('supabase/functions/analyze-review/index.ts'),
      'utf8',
    )

    expect(artifact.featureNames).toEqual(APPROVED_FEATURES)
    for (const featureName of artifact.featureNames) {
      expect(analyzeReviewSource).toContain(`${featureName}:`)
    }

    const result = inferMlClassification(artifact, Object.fromEntries(
      artifact.featureNames.map(featureName => [featureName, 25]),
    ))
    expect(result).not.toBeNull()
    expect(result?.contributions.map(item => item.feature)).toEqual(APPROVED_FEATURES)
  })
})
