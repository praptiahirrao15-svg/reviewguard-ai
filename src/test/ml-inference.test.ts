import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildMlPersistencePayload,
  inferMlClassification,
  parseMlArtifactJson,
  validateMlArtifact,
} from '../../supabase/functions/_shared/ml-inference.ts'

function sigmoid(value: number) {
  if (value >= 0) {
    const exp = Math.exp(-value)
    return 1 / (1 + exp)
  }
  const exp = Math.exp(value)
  return exp / (1 + exp)
}

function tokenize(text: string) {
  const normalized = text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' urltoken ')
    .replace(/www\.\S+/g, ' urltoken ')
    .replace(/[^a-z0-9\s']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!normalized) return []

  return normalized
    .split(' ')
    .map((token) => token.replace(/^'+|'+$/g, ''))
    .filter((token) => token.length >= 2)
}

function ngrams(text: string) {
  const unigrams = tokenize(text)
  const values = [...unigrams]

  for (let index = 0; index < unigrams.length - 1; index += 1) {
    values.push(`${unigrams[index]}__${unigrams[index + 1]}`)
  }

  return values
}

function referenceTfidfProbability(
  artifact: {
    vectorizer: { vocabulary: string[]; idf: number[] }
    coefficients: number[]
    intercept: number
  },
  reviewText: string,
) {
  const termToIndex = new Map(
    artifact.vectorizer.vocabulary.map((term, index) => [term, index]),
  )

  const counts = new Map<number, number>()

  for (const term of ngrams(reviewText)) {
    const index = termToIndex.get(term)
    if (index === undefined) continue
    counts.set(index, (counts.get(index) ?? 0) + 1)
  }

  const sparseValues = [...counts.entries()].map(([index, count]) => ({
    index,
    value: (1 + Math.log(count)) * (artifact.vectorizer.idf[index] ?? 1),
  }))

  const norm = Math.sqrt(
    sparseValues.reduce((sum, item) => sum + item.value * item.value, 0),
  )

  if (norm > 0) {
    for (const item of sparseValues) item.value /= norm
  }

  let score = artifact.intercept

  for (const item of sparseValues) {
    score += item.value * (artifact.coefficients[item.index] ?? 0)
  }

  return sigmoid(score)
}

describe('independent TypeScript ML inference', () => {
  it('supports the legacy numeric logistic-regression artifact', () => {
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

    const result = inferMlClassification(artifact, {
      rating: 5,
      review_length_score: 25,
    })

    expect(result).not.toBeNull()
    expect(result?.probability).toBeGreaterThanOrEqual(0)
    expect(result?.probability).toBeLessThanOrEqual(1)
    expect(['genuine', 'likely_fake']).toContain(result?.prediction)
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

  it('builds null-safe persistence payloads', () => {
    expect(buildMlPersistencePayload(null)).toEqual({
      ml_model_prediction: null,
      ml_model_probability: null,
      ml_model_confidence: null,
      ml_model_version: null,
    })
  })

  it('loads and accepts the real OTT TF-IDF model artifact', () => {
    const artifactPath = path.resolve(
      'artifacts/reviewguard-ott-tfidf-logreg-v1.json',
    )
    const artifact = parseMlArtifactJson(readFileSync(artifactPath, 'utf8'))

    expect(artifact).not.toBeNull()
    expect(artifact?.modelType).toBe('tfidf_logistic_regression')
    expect(artifact?.modelVersion).toBe('reviewguard-ott-tfidf-logreg-v1.0.0')
  })

  it('matches an independent TF-IDF reference calculation on the real artifact', () => {
    const artifactPath = path.resolve(
      'artifacts/reviewguard-ott-tfidf-logreg-v1.json',
    )
    const artifact = JSON.parse(readFileSync(artifactPath, 'utf8')) as {
      modelType: string
      modelVersion: string
      classificationThreshold: number
      vectorizer: { vocabulary: string[]; idf: number[] }
      coefficients: number[]
      intercept: number
    }

    const reviewText =
      'The room was clean and comfortable, the staff were helpful, and the location was convenient for our trip.'

    const expectedProbability = referenceTfidfProbability(artifact, reviewText)

    const result = inferMlClassification(
      artifact,
      {},
      reviewText,
    )

    expect(result).not.toBeNull()
    expect(result?.probability).toBeCloseTo(expectedProbability, 5)

    const expectedPrediction =
      expectedProbability >= artifact.classificationThreshold
        ? 'likely_fake'
        : 'genuine'

    expect(result?.prediction).toBe(expectedPrediction)
    expect(result?.version).toBe(artifact.modelVersion)
    expect(result?.contributions.length).toBeLessThanOrEqual(20)
  })
})