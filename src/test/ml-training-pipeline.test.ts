import { describe, expect, it } from 'vitest'
import { calculateMlInference, createTrainingFixtureRows, trainMlPipeline } from '../../scripts/train-ml-pipeline'

describe('lightweight TypeScript ML training pipeline', () => {
  it('keeps deterministic feature ordering and rejects leakage fields', () => {
    const artifact = trainMlPipeline({ inputPath: 'scripts/tests/ml-training-pipeline-fixture.csv', outputPath: 'artifacts/ml-model.json', modelVersion: 'reviewguard-ml-logreg-v0.1.0', randomSeed: 7, classificationThreshold: 0.5 })
    expect(artifact.featureNames).toEqual(expect.arrayContaining(['review_length_score', 'anomaly_score']))
    expect(artifact.featureNames[0]).toBe('rating')
    expect(artifact.featureNames).not.toContain('deterministic_prediction')
    expect(artifact.featureNames).not.toContain('groq_explanation')
  })

  it('produces standardized values and a portable artifact schema', () => {
    const artifact = trainMlPipeline({ inputPath: 'scripts/tests/ml-training-pipeline-fixture.csv', outputPath: 'artifacts/ml-model.json', modelVersion: 'reviewguard-ml-logreg-v0.1.0', randomSeed: 7, classificationThreshold: 0.5 })
    expect(artifact.modelType).toBe('logistic_regression')
    expect(artifact.modelVersion).toBe('reviewguard-ml-logreg-v0.1.0')
    expect(artifact.coefficients).toBeDefined()
    expect(artifact.means).toBeDefined()
    expect(artifact.standardDeviations).toBeDefined()
    expect(artifact.classificationThreshold).toBe(0.5)
    expect(artifact.trainingMetadata).toBeDefined()
    expect(artifact.dataClassification).toBe('TEST/SMOKE DATA ONLY')
    expect(artifact.trainingDataType).toBe('test_fixture')
  })

  it('calculates sigmoid-based probability, prediction, confidence, and feature contributions', () => {
    const artifact = trainMlPipeline({ inputPath: 'scripts/tests/ml-training-pipeline-fixture.csv', outputPath: 'artifacts/ml-model.json', modelVersion: 'reviewguard-ml-logreg-v0.1.0', randomSeed: 7, classificationThreshold: 0.5 })
    const inference = calculateMlInference(artifact, createTrainingFixtureRows()[0])
    expect(inference.probability).toBeGreaterThanOrEqual(0)
    expect(inference.probability).toBeLessThanOrEqual(1)
    expect(['genuine', 'likely_fake']).toContain(inference.prediction)
    expect(inference.confidence).toBeGreaterThanOrEqual(0)
    expect(inference.confidence).toBeLessThanOrEqual(1)
    expect(inference.contributions).toBeDefined()
  })

  it('keeps training deterministic and reproducible', () => {
    const first = trainMlPipeline({ inputPath: 'scripts/tests/ml-training-pipeline-fixture.csv', outputPath: 'artifacts/ml-model.json', modelVersion: 'reviewguard-ml-logreg-v0.1.0', randomSeed: 7, classificationThreshold: 0.5 })
    const second = trainMlPipeline({ inputPath: 'scripts/tests/ml-training-pipeline-fixture.csv', outputPath: 'artifacts/ml-model.json', modelVersion: 'reviewguard-ml-logreg-v0.1.0', randomSeed: 7, classificationThreshold: 0.5 })
    expect(first.coefficients).toEqual(second.coefficients)
    expect(first.intercept).toBe(second.intercept)
  })
})
