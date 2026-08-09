export interface MlInferenceArtifact {
  modelType: string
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

const SUPPORTED_MODEL_TYPES = new Set(['logistic_regression'])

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

export function parseMlArtifactJson(raw: string | null | undefined): MlInferenceArtifact | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    return validateMlArtifact(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function validateMlArtifact(candidate: unknown): candidate is MlInferenceArtifact {
  if (!isRecord(candidate)) return false
  if (candidate.dataClassification === 'TEST/SMOKE DATA ONLY' || candidate.trainingDataType === 'test_fixture') return false

  const requiredFields = ['modelType', 'modelVersion', 'featureNames', 'coefficients', 'intercept', 'means', 'standardDeviations', 'classificationThreshold']
  if (!requiredFields.every((field) => field in candidate)) return false

  if (typeof candidate.modelType !== 'string' || !SUPPORTED_MODEL_TYPES.has(candidate.modelType)) return false
  if (typeof candidate.modelVersion !== 'string' || !candidate.modelVersion.trim()) return false
  if (!Array.isArray(candidate.featureNames) || candidate.featureNames.length === 0 || !candidate.featureNames.every((name) => typeof name === 'string' && name.length > 0)) return false
  if (!isRecord(candidate.coefficients) || !isRecord(candidate.means) || !isRecord(candidate.standardDeviations)) return false
  if (typeof candidate.intercept !== 'number' || !Number.isFinite(candidate.intercept)) return false
  if (typeof candidate.classificationThreshold !== 'number' || !Number.isFinite(candidate.classificationThreshold) || candidate.classificationThreshold < 0 || candidate.classificationThreshold > 1) return false

  const coefficients = candidate.coefficients as Record<string, unknown>
  const means = candidate.means as Record<string, unknown>
  const standardDeviations = candidate.standardDeviations as Record<string, unknown>
  const featureNames = candidate.featureNames
  if (Object.keys(coefficients).length !== featureNames.length) return false
  if (Object.keys(means).length !== featureNames.length || Object.keys(standardDeviations).length !== featureNames.length) return false
  if (featureNames.some((name) => !(name in coefficients) || !(name in means) || !(name in standardDeviations))) return false
  if (featureNames.some((name) => typeof coefficients[name] !== 'number' || typeof means[name] !== 'number' || typeof standardDeviations[name] !== 'number')) return false

  return true
}

export function inferMlClassification(artifact: unknown, featureValues: Record<string, unknown>): MlInferenceResult | null {
  if (!validateMlArtifact(artifact)) return null
  const contributions = artifact.featureNames.map((featureName) => {
    const rawValue = normalizeFeatureValue(featureValues[featureName])
    const mean = typeof artifact.means[featureName] === 'number' ? artifact.means[featureName] : 0
    const deviation = typeof artifact.standardDeviations[featureName] === 'number' ? artifact.standardDeviations[featureName] : 1
    const coefficient = typeof artifact.coefficients[featureName] === 'number' ? artifact.coefficients[featureName] : 0
    const standardizedValue = standardizeValue(rawValue, mean, deviation)
    return {
      feature: featureName,
      rawValue: round(rawValue),
      standardizedValue: round(standardizedValue),
      coefficient: round(coefficient),
      contribution: round(standardizedValue * coefficient),
    }
  })
  const score = artifact.intercept + contributions.reduce((sum, contribution) => sum + contribution.contribution, 0)
  const probability = clamp(sigmoid(score))
  const prediction = probability >= artifact.classificationThreshold ? 'likely_fake' : 'genuine'
  const confidence = clamp(Math.abs(probability - 0.5) * 2)
  return {
    probability: round(probability),
    prediction,
    confidence: round(confidence),
    version: artifact.modelVersion,
    contributions,
  }
}

export function buildMlPersistencePayload(mlInference: MlInferenceResult | null) {
  return {
    ml_model_prediction: mlInference?.prediction ?? null,
    ml_model_probability: mlInference?.probability ?? null,
    ml_model_confidence: mlInference?.confidence ?? null,
    ml_model_version: mlInference?.version ?? null,
  }
}

export function buildReviewPersistenceUpdate(baseFields: Record<string, unknown>, mlInference: MlInferenceResult | null) {
  return { ...baseFields, ...buildMlPersistencePayload(mlInference) }
}
