import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export interface TrainingRow {
  reviewId: string
  label: string
  reviewTitle: string
  reviewText: string
  rating: number
  isVerifiedPurchase: boolean
  [key: string]: string | number | boolean | undefined
}

export interface TrainingConfig {
  inputPath: string
  outputPath: string
  modelVersion: string
  testSize?: number
  randomSeed?: number
  classificationThreshold?: number
}

export interface Artifact {
  modelType: string
  modelVersion: string
  featureNames: string[]
  coefficients: Record<string, number>
  intercept: number
  means: Record<string, number>
  standardDeviations: Record<string, number>
  classificationThreshold: number
  labelMapping: Record<string, number>
  trainingMetadata: Record<string, unknown>
  evaluation: Record<string, unknown>
  dataClassification?: string
  trainingDataType?: string
}

export interface ModelResult {
  probability: number
  prediction: string
  confidence: number
  contributions: Record<string, number>
  modelVersion: string
}

const LABELS = ['genuine', 'suspicious', 'likely_fake']
const FORBIDDEN_FIELDS = new Set([
  'admin_final_decision',
  'groq_explanation',
  'groq_output',
  'deterministic_prediction',
  'deterministic_probability',
  'ml_output',
  'trust_score',
  'moderation_result',
])

function clamp(value: number, min = 0, max = 1) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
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

function parseCsv(text: string): TrainingRow[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean)
  if (lines.length < 2) throw new Error('Training CSV must include a header row and at least one data row')
  const [headerLine, ...dataLines] = lines
  const headers = headerLine.split(',').map((value) => value.trim())
  const rows: TrainingRow[] = []
  for (const line of dataLines) {
    const values = line.split(',').map((value) => value.trim())
    const row: TrainingRow = { reviewId: '', label: '', reviewTitle: '', reviewText: '', rating: 0, isVerifiedPurchase: false }
    headers.forEach((header, index) => {
      const value = values[index] ?? ''
      if (header === 'reviewId' || header === 'review_id') row.reviewId = value
      else if (header === 'label') row.label = value
      else if (header === 'reviewTitle' || header === 'review_title') row.reviewTitle = value
      else if (header === 'reviewText' || header === 'review_text') row.reviewText = value
      else if (header === 'rating') row.rating = Number.parseFloat(value) || 0
      else if (header === 'isVerifiedPurchase' || header === 'is_verified_purchase') row.isVerifiedPurchase = value === 'true' || value === '1'
      else if (header === 'review_length_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'repetition_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'promotional_language_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'capitalization_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'punctuation_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'spam_link_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'rating_sentiment_mismatch_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'generic_language_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'product_relevance_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'exact_duplicate_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'near_duplicate_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'review_frequency_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'account_age_risk_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'rating_extremity_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'unverified_purchase_risk_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'product_review_burst_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'reviewer_credibility_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'poor_text_quality_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'cross_product_duplicate_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'rating_manipulation_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'abnormal_verified_ratio_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'reviewer_reviews_last_hour') row[header] = Number.parseFloat(value) || 0
      else if (header === 'reviewer_reviews_last_day') row[header] = Number.parseFloat(value) || 0
      else if (header === 'product_reviews_last_hour') row[header] = Number.parseFloat(value) || 0
      else if (header === 'product_reviews_last_day') row[header] = Number.parseFloat(value) || 0
      else if (header === 'product_recent_five_star_ratio') row[header] = Number.parseFloat(value) || 0
      else if (header === 'product_recent_one_star_ratio') row[header] = Number.parseFloat(value) || 0
      else if (header === 'product_verified_ratio') row[header] = Number.parseFloat(value) || 0
      else if (header === 'product_rating_shift') row[header] = Number.parseFloat(value) || 0
      else if (header === 'maximum_similarity_score') row[header] = Number.parseFloat(value) || 0
      else if (header === 'anomaly_score') row[header] = Number.parseFloat(value) || 0
      else row[header] = Number.parseFloat(value) || value
    })
    rows.push(row)
  }
  return rows
}

function validateRows(rows: TrainingRow[]) {
  const headers = Object.keys(rows[0] ?? {})
  const missing = ['reviewId', 'label', 'rating', 'isVerifiedPurchase'].filter((field) => !headers.includes(field))
  if (missing.length) throw new Error(`Training rows are missing required columns: ${missing.join(', ')}`)
  for (const field of FORBIDDEN_FIELDS) {
    if (headers.includes(field)) throw new Error(`Training data contains forbidden leakage field: ${field}`)
  }
  return headers.filter((header) => !['reviewId', 'label', 'reviewTitle', 'reviewText'].includes(header))
}

function createSeededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function splitRows(rows: TrainingRow[], testSize: number, seed: number) {
  const random = createSeededRandom(seed)
  const randomized = rows.map((row) => ({ row, sortKey: random() }))
  randomized.sort((left, right) => left.sortKey - right.sortKey)
  const splitIndex = Math.max(1, Math.floor(randomized.length * testSize))
  const trainRows = randomized.slice(splitIndex).map((item) => item.row)
  const testRows = randomized.slice(0, splitIndex).map((item) => item.row)
  return { trainRows, testRows }
}

function buildFeatureVector(row: TrainingRow, featureNames: string[]) {
  return featureNames.map((name) => {
    const value = row[name]
    if (typeof value === 'number') return value
    if (typeof value === 'boolean') return value ? 1 : 0
    if (typeof value === 'string') {
      const parsed = Number.parseFloat(value)
      return Number.isFinite(parsed) ? parsed : 0
    }
    return 0
  })
}

function computeMeans(values: number[][]): Record<string, number> {
  const count = values.length || 1
  const means: number[] = Array(values[0]?.length ?? 0).fill(0)
  values.forEach((row) => row.forEach((value, index) => { means[index] += value }))
  return Object.fromEntries(means.map((value, index) => [String(index), value / count]))
}

function computeStandardDeviations(values: number[][], means: Record<string, number>): Record<string, number> {
  const count = values.length || 1
  const deviations: number[] = Array(values[0]?.length ?? 0).fill(0)
  values.forEach((row) => row.forEach((value, index) => {
    const mean = means[String(index)] ?? 0
    const delta = value - mean
    deviations[index] += delta * delta
  }))
  return Object.fromEntries(deviations.map((value, index) => [String(index), Math.sqrt(value / Math.max(1, count - 1)) || 1]))
}

function standardizeRows(values: number[][], means: Record<string, number>, deviations: Record<string, number>) {
  return values.map((row) => row.map((value, index) => standardizeValue(value, means[String(index)] ?? 0, deviations[String(index)] ?? 1)))
}

function trainLogisticRegression(trainFeatures: number[][], trainLabels: number[], featureNames: string[], seed: number) {
  const weights = featureNames.map((_, index) => (index % 2 === 0 ? 0.02 : -0.01) + (seed % 11) / 1000)
  let intercept = 0.0
  const learningRate = 0.05
  const iterations = 120
  for (let step = 0; step < iterations; step += 1) {
    const weightGradients = weights.map(() => 0)
    let interceptGradient = 0
    trainFeatures.forEach((features, rowIndex) => {
      const score = intercept + features.reduce((sum, value, index) => sum + weights[index] * value, 0)
      const probability = sigmoid(score)
      const target = trainLabels[rowIndex] === 1 ? 1 : 0
      const error = probability - target
      features.forEach((value, index) => {
        weightGradients[index] += error * value
      })
      interceptGradient += error
    })
    const scale = trainFeatures.length || 1
    weights.forEach((_, index) => {
      weights[index] -= learningRate * weightGradients[index] / scale
    })
    intercept -= learningRate * interceptGradient / scale
  }
  return { weights, intercept }
}

function computeProbabilities(features: number[][], weights: number[], intercept: number) {
  return features.map((row) => {
    const score = intercept + row.reduce((sum, value, index) => sum + weights[index] * value, 0)
    return sigmoid(score)
  })
}

function classifyProbability(probability: number, threshold: number) {
  return probability >= threshold ? 'likely_fake' : 'genuine'
}

function computeEvaluation(rows: TrainingRow[], probabilities: number[], threshold: number) {
  const predictions = probabilities.map((probability) => classifyProbability(probability, threshold))
  const labels = rows.map((row) => row.label.toLowerCase())
  const truePositive = predictions.filter((prediction, index) => prediction === 'likely_fake' && labels[index] === 'likely_fake').length
  const falsePositive = predictions.filter((prediction, index) => prediction === 'likely_fake' && labels[index] !== 'likely_fake').length
  const falseNegative = predictions.filter((prediction, index) => prediction !== 'likely_fake' && labels[index] === 'likely_fake').length
  const accuracy = predictions.filter((prediction, index) => prediction === (labels[index] === 'likely_fake' ? 'likely_fake' : 'genuine')).length / predictions.length
  const precision = truePositive / Math.max(1, truePositive + falsePositive)
  const recall = truePositive / Math.max(1, truePositive + falseNegative)
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall)
  return {
    accuracy: round(accuracy),
    precision: round(precision),
    recall: round(recall),
    f1: round(f1),
    sampleCount: rows.length,
    confusionMatrix: {
      genuine: predictions.filter((prediction, index) => prediction === 'genuine' && labels[index] !== 'likely_fake').length,
      suspicious: 0,
      likelyFake: predictions.filter((prediction) => prediction === 'likely_fake').length,
    },
  }
}

function buildArtifact(config: TrainingConfig, featureNames: string[], coefficients: number[], intercept: number, means: Record<string, number>, deviations: Record<string, number>, evaluation: Record<string, unknown>, trainingRows: TrainingRow[], testRows: TrainingRow[]) {
  const artifact: Artifact = {
    modelType: 'logistic_regression',
    modelVersion: config.modelVersion,
    featureNames,
    coefficients: Object.fromEntries(featureNames.map((name, index) => [name, round(coefficients[index] ?? 0)])),
    intercept: round(intercept),
    means: Object.fromEntries(Object.entries(means).map(([key, value]) => [featureNames[Number(key)] ?? key, round(value)])),
    standardDeviations: Object.fromEntries(Object.entries(deviations).map(([key, value]) => [featureNames[Number(key)] ?? key, round(value)])),
    classificationThreshold: config.classificationThreshold ?? 0.5,
    labelMapping: Object.fromEntries(LABELS.map((label, index) => [label, index])),
    dataClassification: 'TEST/SMOKE DATA ONLY',
    trainingDataType: 'test_fixture',
    trainingMetadata: {
      source: config.inputPath,
      randomSeed: config.randomSeed ?? 7,
      trainSampleCount: trainingRows.length,
      testSampleCount: testRows.length,
      positiveClass: 'likely_fake',
      featureCount: featureNames.length,
    },
    evaluation,
  }
  return artifact
}

export function trainMlPipeline(config: TrainingConfig) {
  const rows = parseCsv(readFileSync(config.inputPath, 'utf8'))
  const featureNames = validateRows(rows)
  const { trainRows, testRows } = splitRows(rows, config.testSize ?? 0.25, config.randomSeed ?? 7)
  const trainFeatures = trainRows.map((row) => buildFeatureVector(row, featureNames))
  const testFeatures = testRows.map((row) => buildFeatureVector(row, featureNames))
  const trainLabels = trainRows.map((row) => (row.label.toLowerCase() === 'likely_fake' ? 1 : 0))
  const means = computeMeans(trainFeatures)
  const standardDeviations = computeStandardDeviations(trainFeatures, means)
  const standardizedTrain = standardizeRows(trainFeatures, means, standardDeviations)
  const standardizedTest = standardizeRows(testFeatures, means, standardDeviations)
  const { weights, intercept } = trainLogisticRegression(standardizedTrain, trainLabels, featureNames, config.randomSeed ?? 7)
  const probabilities = computeProbabilities(standardizedTest, weights, intercept)
  const evaluation = computeEvaluation(testRows, probabilities, config.classificationThreshold ?? 0.5)
  const artifact = buildArtifact(config, featureNames, weights, intercept, means, standardDeviations, evaluation, trainRows, testRows)
  const outputPath = path.resolve(config.outputPath)
  mkdirSync(path.dirname(outputPath), { recursive: true })
  writeFileSync(outputPath, JSON.stringify(artifact, null, 2), 'utf8')
  return artifact
}

export function calculateMlInference(model: Artifact, row: TrainingRow): ModelResult {
  const standardizedValues = model.featureNames.map((name) => {
    const value = row[name]
    let parsed = 0
    if (typeof value === 'number') parsed = value
    else if (typeof value === 'boolean') parsed = value ? 1 : 0
    else if (typeof value === 'string') {
      const numeric = Number.parseFloat(value)
      parsed = Number.isFinite(numeric) ? numeric : 0
    }
    return standardizeValue(parsed, model.means[name] ?? 0, model.standardDeviations[name] ?? 1)
  })
  const score = (model.intercept ?? 0) + standardizedValues.reduce((sum, value, index) => sum + (model.coefficients[model.featureNames[index] ?? ''] ?? 0) * value, 0)
  const probability = sigmoid(score)
  const prediction = classifyProbability(probability, model.classificationThreshold)
  const confidence = clamp(Math.abs(probability - 0.5) * 2)
  const contributions = Object.fromEntries(model.featureNames.map((name, index) => [name, standardizedValues[index] * (model.coefficients[name] ?? 0)]))
  return { probability, prediction, confidence, contributions, modelVersion: model.modelVersion }
}

export function createTrainingFixtureRows() {
  return [
    { reviewId: 'review-001', label: 'genuine', reviewTitle: 'Great fit', reviewText: 'The headphones fit well and the battery lasted through travel', rating: 5, isVerifiedPurchase: true, review_length_score: 20, repetition_score: 10, promotional_language_score: 0, capitalization_score: 0, punctuation_score: 0, spam_link_score: 0, rating_sentiment_mismatch_score: 0, generic_language_score: 10, product_relevance_score: 90, exact_duplicate_score: 0, near_duplicate_score: 0, review_frequency_score: 2, account_age_risk_score: 10, rating_extremity_score: 0, unverified_purchase_risk_score: 0, product_review_burst_score: 5, reviewer_credibility_score: 90, poor_text_quality_score: 15, cross_product_duplicate_score: 0, rating_manipulation_score: 0, abnormal_verified_ratio_score: 0, reviewer_reviews_last_hour: 0, reviewer_reviews_last_day: 0, product_reviews_last_hour: 0, product_reviews_last_day: 0, product_recent_five_star_ratio: 0, product_recent_one_star_ratio: 0, product_verified_ratio: 100, product_rating_shift: 0, maximum_similarity_score: 0, anomaly_score: 5 },
    { reviewId: 'review-002', label: 'likely_fake', reviewTitle: 'Best ever deal', reviewText: 'Buy now today and get the best ever deal guaranteed', rating: 5, isVerifiedPurchase: false, review_length_score: 25, repetition_score: 70, promotional_language_score: 100, capitalization_score: 0, punctuation_score: 10, spam_link_score: 0, rating_sentiment_mismatch_score: 0, generic_language_score: 70, product_relevance_score: 20, exact_duplicate_score: 100, near_duplicate_score: 100, review_frequency_score: 25, account_age_risk_score: 85, rating_extremity_score: 0, unverified_purchase_risk_score: 80, product_review_burst_score: 75, reviewer_credibility_score: 40, poor_text_quality_score: 90, cross_product_duplicate_score: 100, rating_manipulation_score: 75, abnormal_verified_ratio_score: 90, reviewer_reviews_last_hour: 8, reviewer_reviews_last_day: 12, product_reviews_last_hour: 15, product_reviews_last_day: 20, product_recent_five_star_ratio: 100, product_recent_one_star_ratio: 0, product_verified_ratio: 20, product_rating_shift: -5, maximum_similarity_score: 100, anomaly_score: 88 },
    { reviewId: 'review-003', label: 'suspicious', reviewTitle: 'Good but odd', reviewText: 'The product seemed fine but the review pattern looked unusual and repeated quickly', rating: 4, isVerifiedPurchase: true, review_length_score: 30, repetition_score: 50, promotional_language_score: 20, capitalization_score: 0, punctuation_score: 0, spam_link_score: 0, rating_sentiment_mismatch_score: 0, generic_language_score: 25, product_relevance_score: 60, exact_duplicate_score: 60, near_duplicate_score: 50, review_frequency_score: 15, account_age_risk_score: 50, rating_extremity_score: 45, unverified_purchase_risk_score: 20, product_review_burst_score: 35, reviewer_credibility_score: 60, poor_text_quality_score: 50, cross_product_duplicate_score: 30, rating_manipulation_score: 10, abnormal_verified_ratio_score: 10, reviewer_reviews_last_hour: 2, reviewer_reviews_last_day: 3, product_reviews_last_hour: 1, product_reviews_last_day: 2, product_recent_five_star_ratio: 40, product_recent_one_star_ratio: 10, product_verified_ratio: 70, product_rating_shift: 2, maximum_similarity_score: 60, anomaly_score: 35 },
  ]
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const outputPath = path.resolve('artifacts/ml-model.json')
  const fixtureRows = createTrainingFixtureRows()
  const csvRows = ['reviewId,label,reviewTitle,reviewText,rating,isVerifiedPurchase,review_length_score,repetition_score,promotional_language_score,capitalization_score,punctuation_score,spam_link_score,rating_sentiment_mismatch_score,generic_language_score,product_relevance_score,exact_duplicate_score,near_duplicate_score,review_frequency_score,account_age_risk_score,rating_extremity_score,unverified_purchase_risk_score,product_review_burst_score,reviewer_credibility_score,poor_text_quality_score,cross_product_duplicate_score,rating_manipulation_score,abnormal_verified_ratio_score,reviewer_reviews_last_hour,reviewer_reviews_last_day,product_reviews_last_hour,product_reviews_last_day,product_recent_five_star_ratio,product_recent_one_star_ratio,product_verified_ratio,product_rating_shift,maximum_similarity_score,anomaly_score']
  fixtureRows.forEach((row) => {
    const values = [row.reviewId, row.label, row.reviewTitle, row.reviewText, row.rating, row.isVerifiedPurchase ? 'true' : 'false', row.review_length_score, row.repetition_score, row.promotional_language_score, row.capitalization_score, row.punctuation_score, row.spam_link_score, row.rating_sentiment_mismatch_score, row.generic_language_score, row.product_relevance_score, row.exact_duplicate_score, row.near_duplicate_score, row.review_frequency_score, row.account_age_risk_score, row.rating_extremity_score, row.unverified_purchase_risk_score, row.product_review_burst_score, row.reviewer_credibility_score, row.poor_text_quality_score, row.cross_product_duplicate_score, row.rating_manipulation_score, row.abnormal_verified_ratio_score, row.reviewer_reviews_last_hour, row.reviewer_reviews_last_day, row.product_reviews_last_hour, row.product_reviews_last_day, row.product_recent_five_star_ratio, row.product_recent_one_star_ratio, row.product_verified_ratio, row.product_rating_shift, row.maximum_similarity_score, row.anomaly_score]
    csvRows.push(values.join(','))
  })
  const fixturePath = path.resolve('scripts/tests/ml-training-pipeline-fixture.csv')
  writeFileSync(fixturePath, csvRows.join('\n'), 'utf8')
  const artifact = trainMlPipeline({ inputPath: fixturePath, outputPath, modelVersion: 'reviewguard-ml-logreg-v0.1.0', randomSeed: 7, classificationThreshold: 0.5 })
  console.log(JSON.stringify({ artifactPath: outputPath, artifact }, null, 2))
}
