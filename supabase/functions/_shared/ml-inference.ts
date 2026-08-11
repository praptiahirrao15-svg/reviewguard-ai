export interface LegacyMlInferenceArtifact {
  modelType: 'logistic_regression'
  modelVersion: string
  featureNames: string[]
  coefficients: Record<string, number>
  intercept: number
  means: Record<string, number>
  standardDeviations: Record<string, number>
  classificationThreshold: number
  labelMapping?: Record<string, number>
  trainingMetadata?: Record<string, unknown>
  evaluation?: Record<string, unknown>
  dataClassification?: string
  trainingDataType?: string
}

export interface TfidfMlInferenceArtifact {
  modelType: 'tfidf_logistic_regression'
  modelVersion: string
  classificationThreshold: number
  positiveClass: 'likely_fake'
  vectorizer: {
    ngramRange: [1, 2]
    minDocumentFrequency: number
    maxFeatures: number
    vocabulary: string[]
    idf: number[]
    l2Normalize: true
  }
  coefficients: number[]
  intercept: number
  trainingMetadata?: Record<string, unknown>
  evaluation?: Record<string, unknown>
  dataClassification?: string
  trainingDataType?: string
}

export type MlInferenceArtifact =
  | LegacyMlInferenceArtifact
  | TfidfMlInferenceArtifact

export interface MlInferenceContribution {
  feature: string
  rawValue: number
  standardizedValue: number
  coefficient: number
  contribution: number
}

export interface MlInferenceResult {
  probability: number
  prediction: 'genuine' | 'likely_fake'
  confidence: number
  version: string
  contributions: MlInferenceContribution[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clamp(value: number, minimum = 0, maximum = 1) {
  if (!Number.isFinite(value)) return minimum
  return Math.min(maximum, Math.max(minimum, value))
}

function round(value: number, digits = 6) {
  const multiplier = 10 ** digits
  return Math.round(value * multiplier) / multiplier
}

function sigmoid(value: number) {
  if (value >= 0) {
    const exp = Math.exp(-value)
    return 1 / (1 + exp)
  }
  const exp = Math.exp(value)
  return exp / (1 + exp)
}

function standardizeValue(value: number, mean: number, deviation: number) {
  if (deviation <= 0) return 0
  return (value - mean) / deviation
}

function normalizeFeatureValue(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function artifactMetadata(candidate: Record<string, unknown>) {
  const trainingMetadata = isRecord(candidate.trainingMetadata)
    ? candidate.trainingMetadata
    : {}

  return {
    dataClassification:
      typeof candidate.dataClassification === 'string'
        ? candidate.dataClassification
        : typeof trainingMetadata.dataClassification === 'string'
          ? trainingMetadata.dataClassification
          : undefined,
    trainingDataType:
      typeof candidate.trainingDataType === 'string'
        ? candidate.trainingDataType
        : typeof trainingMetadata.trainingDataType === 'string'
          ? trainingMetadata.trainingDataType
          : undefined,
  }
}

function isRejectedTestArtifact(candidate: Record<string, unknown>) {
  const metadata = artifactMetadata(candidate)
  return (
    metadata.dataClassification === 'TEST/SMOKE DATA ONLY' ||
    metadata.trainingDataType === 'test_fixture'
  )
}

function validateLegacyMlArtifact(candidate: Record<string, unknown>) {
  if (candidate.modelType !== 'logistic_regression') return false
  if (typeof candidate.modelVersion !== 'string' || !candidate.modelVersion.trim()) return false
  if (!Array.isArray(candidate.featureNames) || candidate.featureNames.length === 0) return false
  if (!candidate.featureNames.every((name) => typeof name === 'string' && name.length > 0)) return false
  if (!isRecord(candidate.coefficients) || !isRecord(candidate.means) || !isRecord(candidate.standardDeviations)) return false
  if (typeof candidate.intercept !== 'number' || !Number.isFinite(candidate.intercept)) return false
  if (typeof candidate.classificationThreshold !== 'number' || !Number.isFinite(candidate.classificationThreshold)) return false
  if (candidate.classificationThreshold < 0 || candidate.classificationThreshold > 1) return false

  const featureNames = candidate.featureNames as string[]
  const coefficients = candidate.coefficients
  const means = candidate.means
  const standardDeviations = candidate.standardDeviations

  if (Object.keys(coefficients).length !== featureNames.length) return false
  if (Object.keys(means).length !== featureNames.length) return false
  if (Object.keys(standardDeviations).length !== featureNames.length) return false

  return featureNames.every((name) =>
    typeof coefficients[name] === 'number' &&
    Number.isFinite(coefficients[name] as number) &&
    typeof means[name] === 'number' &&
    Number.isFinite(means[name] as number) &&
    typeof standardDeviations[name] === 'number' &&
    Number.isFinite(standardDeviations[name] as number)
  )
}

function validateTfidfMlArtifact(candidate: Record<string, unknown>) {
  if (candidate.modelType !== 'tfidf_logistic_regression') return false
  if (typeof candidate.modelVersion !== 'string' || !candidate.modelVersion.trim()) return false
  if (candidate.positiveClass !== 'likely_fake') return false
  if (typeof candidate.intercept !== 'number' || !Number.isFinite(candidate.intercept)) return false
  if (typeof candidate.classificationThreshold !== 'number' || !Number.isFinite(candidate.classificationThreshold)) return false
  if (candidate.classificationThreshold < 0 || candidate.classificationThreshold > 1) return false
  if (!isRecord(candidate.vectorizer)) return false

  const vectorizer = candidate.vectorizer
  if (!Array.isArray(vectorizer.ngramRange) || vectorizer.ngramRange.length !== 2) return false
  if (vectorizer.ngramRange[0] !== 1 || vectorizer.ngramRange[1] !== 2) return false
  if (vectorizer.l2Normalize !== true) return false

  if (!Array.isArray(vectorizer.vocabulary) || vectorizer.vocabulary.length === 0) return false
  if (!vectorizer.vocabulary.every((term) => typeof term === 'string' && term.length > 0)) return false

  if (!Array.isArray(vectorizer.idf) || vectorizer.idf.length !== vectorizer.vocabulary.length) return false
  if (!vectorizer.idf.every((value) => typeof value === 'number' && Number.isFinite(value))) return false

  if (!Array.isArray(candidate.coefficients) || candidate.coefficients.length !== vectorizer.vocabulary.length) return false
  if (!candidate.coefficients.every((value) => typeof value === 'number' && Number.isFinite(value))) return false

  return true
}

export function validateMlArtifact(candidate: unknown): candidate is MlInferenceArtifact {
  if (!isRecord(candidate)) return false
  if (isRejectedTestArtifact(candidate)) return false

  if (candidate.modelType === 'logistic_regression') {
    return validateLegacyMlArtifact(candidate)
  }

  if (candidate.modelType === 'tfidf_logistic_regression') {
    return validateTfidfMlArtifact(candidate)
  }

  return false
}

export function parseMlArtifactJson(
  raw: string | null | undefined,
): MlInferenceArtifact | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null

  try {
    const parsed = JSON.parse(raw) as unknown
    return validateMlArtifact(parsed) ? parsed : null
  } catch {
    return null
  }
}

function inferLegacyClassification(
  artifact: LegacyMlInferenceArtifact,
  featureValues: Record<string, unknown>,
): MlInferenceResult {
  const contributions = artifact.featureNames.map((featureName) => {
    const rawValue = normalizeFeatureValue(featureValues[featureName])
    const mean = artifact.means[featureName] ?? 0
    const deviation = artifact.standardDeviations[featureName] ?? 1
    const coefficient = artifact.coefficients[featureName] ?? 0
    const standardizedValue = standardizeValue(rawValue, mean, deviation)

    return {
      feature: featureName,
      rawValue: round(rawValue),
      standardizedValue: round(standardizedValue),
      coefficient: round(coefficient),
      contribution: round(standardizedValue * coefficient),
    }
  })

  const score =
    artifact.intercept +
    contributions.reduce((sum, item) => sum + item.contribution, 0)

  const probability = clamp(sigmoid(score))
  const prediction =
    probability >= artifact.classificationThreshold ? 'likely_fake' : 'genuine'
  const confidence = clamp(Math.abs(probability - 0.5) * 2)

  return {
    probability: round(probability),
    prediction,
    confidence: round(confidence),
    version: artifact.modelVersion,
    contributions,
  }
}

function tokenizeReviewText(text: string) {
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

function buildReviewNgrams(text: string) {
  const unigrams = tokenizeReviewText(text)
  const values = [...unigrams]

  for (let index = 0; index < unigrams.length - 1; index += 1) {
    values.push(`${unigrams[index]}__${unigrams[index + 1]}`)
  }

  return values
}

function inferTfidfClassification(
  artifact: TfidfMlInferenceArtifact,
  reviewText: string,
): MlInferenceResult {
  const vocabulary = artifact.vectorizer.vocabulary
  const termToIndex = new Map(vocabulary.map((term, index) => [term, index]))
  const counts = new Map<number, number>()

  for (const term of buildReviewNgrams(reviewText)) {
    const index = termToIndex.get(term)
    if (index === undefined) continue
    counts.set(index, (counts.get(index) ?? 0) + 1)
  }

  const sparseValues = [...counts.entries()].map(([index, count]) => {
    const tf = 1 + Math.log(count)
    const tfidf = tf * (artifact.vectorizer.idf[index] ?? 1)
    return { index, value: tfidf }
  })

  const norm = Math.sqrt(
    sparseValues.reduce((sum, item) => sum + item.value * item.value, 0),
  )

  if (norm > 0) {
    for (const item of sparseValues) item.value /= norm
  }

  let score = artifact.intercept
  const contributions: MlInferenceContribution[] = []

  for (const item of sparseValues) {
    const coefficient = artifact.coefficients[item.index] ?? 0
    const contribution = item.value * coefficient
    score += contribution

    contributions.push({
      feature: vocabulary[item.index] ?? `feature_${item.index}`,
      rawValue: round(item.value),
      standardizedValue: round(item.value),
      coefficient: round(coefficient),
      contribution: round(contribution),
    })
  }

  const probability = clamp(sigmoid(score))
  const prediction =
    probability >= artifact.classificationThreshold ? 'likely_fake' : 'genuine'
  const confidence = clamp(Math.abs(probability - 0.5) * 2)

  return {
    probability: round(probability),
    prediction,
    confidence: round(confidence),
    version: artifact.modelVersion,
    contributions: contributions
      .sort((left, right) => Math.abs(right.contribution) - Math.abs(left.contribution))
      .slice(0, 20),
  }
}

export function inferMlClassification(
  artifact: unknown,
  featureValues: Record<string, unknown>,
  reviewText?: string,
): MlInferenceResult | null {
  if (!validateMlArtifact(artifact)) return null

  if (artifact.modelType === 'tfidf_logistic_regression') {
    const resolvedReviewText =
      typeof reviewText === 'string'
        ? reviewText
        : typeof featureValues.reviewText === 'string'
          ? featureValues.reviewText
          : typeof featureValues.review_text === 'string'
            ? featureValues.review_text
            : ''

    if (!resolvedReviewText.trim()) return null
    return inferTfidfClassification(artifact, resolvedReviewText)
  }

  return inferLegacyClassification(artifact, featureValues)
}

export function buildMlPersistencePayload(
  mlInference: MlInferenceResult | null,
) {
  return {
    ml_model_prediction: mlInference?.prediction ?? null,
    ml_model_probability: mlInference?.probability ?? null,
    ml_model_confidence: mlInference?.confidence ?? null,
    ml_model_version: mlInference?.version ?? null,
  }
}

export function buildReviewPersistenceUpdate(
  baseFields: Record<string, unknown>,
  mlInference: MlInferenceResult | null,
) {
  return { ...baseFields, ...buildMlPersistencePayload(mlInference) }
}
