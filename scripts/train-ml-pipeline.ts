import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export interface TrainingRow {
  reviewId: string
  label: string
  reviewText: string
  [key: string]: string | number | boolean | undefined
}

export interface TrainingConfig {
  inputPath: string
  outputPath: string
  modelVersion: string
  testSize?: number
  randomSeed?: number
  classificationThreshold?: number
  requireRealDataset?: boolean
  dataClassification?: string
  trainingDataType?: string
  splitGroupByReviewId?: Record<string, string>
  trainingMetadata?: Record<string, unknown>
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

export interface TrainingDatasetValidationReport {
  isValid: boolean
  errors: string[]
  summary: {
    rowCount: number
    labelDistribution: Record<string, number>
    featureCount: number
    duplicateReviewIds: number
  }
}

export interface TrainingDatasetValidationOptions {
  strict?: boolean
  minimumRows?: number
  minimumClassSize?: number
}
const LABELS = ['genuine', 'suspicious', 'likely_fake']

export const APPROVED_TEXT_FEATURE_NAMES = [
  'review_length_score',
  'repetition_score',
  'promotional_language_score',
  'capitalization_score',
  'punctuation_score',
  'spam_link_score',
  'generic_language_score',
  'poor_text_quality_score',
] as const

const IDENTITY_FIELDS = ['reviewId', 'label', 'reviewText']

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

export function parseCsvRecords(text: string): string[][] {
  const records: string[][] = []
  let record: string[] = []
  let field = ''
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else quoted = false
      } else field += character
    } else if (character === '"') quoted = true
    else if (character === ',') {
      record.push(field)
      field = ''
    } else if (character === '\n') {
      record.push(field.replace(/\r$/, ''))
      if (record.some(value => value.length > 0)) records.push(record)
      record = []
      field = ''
    } else field += character
  }

  if (quoted) throw new Error('Training CSV contains an unterminated quoted field')
  if (field.length > 0 || record.length > 0) {
    record.push(field.replace(/\r$/, ''))
    if (record.some(value => value.length > 0)) records.push(record)
  }
  return records
}

export function parseTrainingCsv(text: string): TrainingRow[] {
  const records = parseCsvRecords(text)
  if (records.length < 2) throw new Error('Training CSV must include a header row and at least one data row')
  const headers = records[0].map(value => value.trim())
  return records.slice(1).map((values, rowIndex) => {
    if (values.length !== headers.length) {
      throw new Error(`Training CSV row ${rowIndex + 2} has ${values.length} fields; expected ${headers.length}`)
    }
    const row: TrainingRow = { reviewId: '', label: '', reviewText: '' }
    headers.forEach((header, index) => {
      const value = values[index] ?? ''
      if (header === 'reviewId' || header === 'review_id') row.reviewId = value
      else if (header === 'label') row.label = value
      else if (header === 'reviewText' || header === 'review_text') row.reviewText = value
      else if ((APPROVED_TEXT_FEATURE_NAMES as readonly string[]).includes(header)) {
        const numeric = Number.parseFloat(value)
        row[header] = Number.isFinite(numeric) ? numeric : Number.NaN
      } else row[header] = value
    })
    return row
  })
}

function validateRows(rows: TrainingRow[]) {
  const headers = Object.keys(rows[0] ?? {})
  const missing = [...IDENTITY_FIELDS, ...APPROVED_TEXT_FEATURE_NAMES].filter((field) => !headers.includes(field))
  if (missing.length) throw new Error(`Training rows are missing required columns: ${missing.join(', ')}`)
  for (const field of FORBIDDEN_FIELDS) {
    if (headers.includes(field)) throw new Error(`Training data contains forbidden leakage field: ${field}`)
  }
  const unexpected = headers.filter(header => !IDENTITY_FIELDS.includes(header) && !(APPROVED_TEXT_FEATURE_NAMES as readonly string[]).includes(header))
  if (unexpected.length) throw new Error(`Training data contains non-approved columns: ${unexpected.join(', ')}`)
  return [...APPROVED_TEXT_FEATURE_NAMES]
}

export function validateTrainingDataset(rows: TrainingRow[], options: TrainingDatasetValidationOptions = {}): TrainingDatasetValidationReport {
  const strict = options.strict ?? true
  const minimumRows = options.minimumRows ?? (strict ? 24 : 3)
  const minimumClassSize = options.minimumClassSize ?? (strict ? 6 : 1)
  const errors: string[] = []
  const normalizedLabels = rows.map((row) => row.label?.toString().trim().toLowerCase())
  const labelDistribution = normalizedLabels.reduce<Record<string, number>>((accumulator, label) => {
    if (typeof label === 'string') accumulator[label] = (accumulator[label] ?? 0) + 1
    return accumulator
  }, {})
  const reviewIds = rows.map((row) => row.reviewId?.toString().trim())
  const duplicateReviewIds = reviewIds.filter((reviewId, index) => reviewId && reviewIds.indexOf(reviewId) !== index).length
  const headers = Object.keys(rows[0] ?? {})
  const missing = [...IDENTITY_FIELDS, ...APPROVED_TEXT_FEATURE_NAMES].filter((field) => !headers.includes(field))
  if (missing.length) errors.push(`Training rows are missing required columns: ${missing.join(', ')}`)
  for (const field of FORBIDDEN_FIELDS) {
    if (headers.includes(field)) errors.push(`Training data contains forbidden leakage field: ${field}`)
  }
  const unexpected = headers.filter(header => !IDENTITY_FIELDS.includes(header) && !(APPROVED_TEXT_FEATURE_NAMES as readonly string[]).includes(header))
  if (unexpected.length) errors.push(`Training data contains non-approved columns: ${unexpected.join(', ')}`)
  for (const row of rows) {
    for (const featureName of APPROVED_TEXT_FEATURE_NAMES) {
      if (typeof row[featureName] !== 'number' || !Number.isFinite(row[featureName])) {
        errors.push(`Training data contains a non-numeric value for ${featureName}`)
        break
      }
    }
  }
  const invalidLabels = normalizedLabels.filter((label) => label !== undefined && !LABELS.includes(label))
  if (invalidLabels.length) errors.push(`Training data contains unsupported labels: ${invalidLabels.join(', ')}`)
  if (strict) {
    if (rows.length < minimumRows) errors.push(`Dataset size is too small for a real labelled training set: expected at least ${minimumRows} rows, received ${rows.length}`)
    const presentLabels = Object.keys(labelDistribution).filter((label) => (labelDistribution[label] ?? 0) > 0)
    if (presentLabels.length < 2) errors.push('Real labelled training data must contain at least two distinct classes')
    const classCounts = presentLabels.map((label) => labelDistribution[label] ?? 0)
    if (classCounts.some((count) => count < minimumClassSize)) errors.push(`Class balance is too weak for a real labelled training set: each class needs at least ${minimumClassSize} samples`)
    const smallestCount = classCounts.length ? Math.min(...classCounts) : 0
    if (smallestCount > 0 && smallestCount < 4) errors.push('Class balance is too skewed for a real labelled training set')
  }
  if (duplicateReviewIds > 0) errors.push(`Duplicate review identifiers detected: ${duplicateReviewIds}`)
  return {
    isValid: errors.length === 0,
    errors,
    summary: {
      rowCount: rows.length,
      labelDistribution,
      featureCount: APPROVED_TEXT_FEATURE_NAMES.filter(header => headers.includes(header)).length,
      duplicateReviewIds,
    },
  }
}

function createSeededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function splitRows(rows: TrainingRow[], testSize: number, seed: number, splitGroupByReviewId?: Record<string, string>) {
  const random = createSeededRandom(seed)
  if (splitGroupByReviewId) {
    const groups = new Map<string, TrainingRow[]>()
    for (const row of rows) {
      const groupId = splitGroupByReviewId[row.reviewId]
      if (!groupId) throw new Error(`Missing split group for review: ${row.reviewId}`)
      groups.set(groupId, [...(groups.get(groupId) ?? []), row])
    }
    const randomizedGroups = [...groups.entries()]
      .map(([groupId, groupRows]) => ({ groupId, groupRows, sortKey: random() }))
      .sort((left, right) => left.sortKey - right.sortKey)
    const target = Math.max(1, Math.floor(rows.length * testSize))
    const testGroups = new Set<string>()
    let testCount = 0
    for (const group of randomizedGroups) {
      if (testCount >= target) break
      testGroups.add(group.groupId)
      testCount += group.groupRows.length
    }
    const trainRows = rows.filter(row => !testGroups.has(splitGroupByReviewId[row.reviewId]))
    const testRows = rows.filter(row => testGroups.has(splitGroupByReviewId[row.reviewId]))
    for (const label of ['genuine', 'likely_fake']) {
      if (!trainRows.some(row => row.label === label) || !testRows.some(row => row.label === label)) {
        throw new Error(`Group-aware split lost class "${label}" from train or test set`)
      }
    }
    return { trainRows, testRows, trainGroupCount: groups.size - testGroups.size, testGroupCount: testGroups.size }
  }
  const randomized = rows.map((row) => ({ row, sortKey: random() }))
  randomized.sort((left, right) => left.sortKey - right.sortKey)
  const splitIndex = Math.max(1, Math.floor(randomized.length * testSize))
  const trainRows = randomized.slice(splitIndex).map((item) => item.row)
  const testRows = randomized.slice(0, splitIndex).map((item) => item.row)
  return { trainRows, testRows, trainGroupCount: undefined, testGroupCount: undefined }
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
  const iterations = 2000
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
      trueNegative: predictions.filter((prediction, index) => prediction === 'genuine' && labels[index] !== 'likely_fake').length,
      falsePositive,
      falseNegative,
      truePositive,
    },
  }
}

function buildArtifact(config: TrainingConfig, featureNames: string[], coefficients: number[], intercept: number, means: Record<string, number>, deviations: Record<string, number>, evaluation: Record<string, unknown>, trainingRows: TrainingRow[], testRows: TrainingRow[], splitMetadata: { trainGroupCount?: number; testGroupCount?: number }) {
  const artifact: Artifact = {
    modelType: 'logistic_regression',
    modelVersion: config.modelVersion,
    featureNames,
    coefficients: Object.fromEntries(featureNames.map((name, index) => [name, round(coefficients[index] ?? 0)])),
    intercept: round(intercept),
    means: Object.fromEntries(Object.entries(means).map(([key, value]) => [featureNames[Number(key)] ?? key, round(value)])),
    standardDeviations: Object.fromEntries(Object.entries(deviations).map(([key, value]) => [featureNames[Number(key)] ?? key, round(value)])),
    classificationThreshold: config.classificationThreshold ?? 0.5,
    labelMapping: { genuine: 0, likely_fake: 1 },
    dataClassification: config.dataClassification ?? 'TEST/SMOKE DATA ONLY',
    trainingDataType: config.trainingDataType ?? 'test_fixture',
    trainingMetadata: {
      source: path.relative(process.cwd(), config.inputPath).replace(/\\/g, '/'),
      randomSeed: config.randomSeed ?? 7,
      trainSampleCount: trainingRows.length,
      testSampleCount: testRows.length,
      positiveClass: 'likely_fake',
      featureCount: featureNames.length,
      splitStrategy: config.splitGroupByReviewId ? 'group-aware holdout' : 'seeded random holdout',
      ...(splitMetadata.trainGroupCount === undefined ? {} : {
        trainGroupCount: splitMetadata.trainGroupCount,
        testGroupCount: splitMetadata.testGroupCount,
      }),
      ...config.trainingMetadata,
    },
    evaluation,
  }
  return artifact
}

export function trainMlPipeline(config: TrainingConfig) {
  const rows = parseTrainingCsv(readFileSync(config.inputPath, 'utf8'))
  const featureNames = validateRows(rows)
  const validationReport = validateTrainingDataset(rows, { strict: config.requireRealDataset ?? false })
  if (config.requireRealDataset && !validationReport.isValid) {
    throw new Error(`Real labelled dataset validation failed: ${validationReport.errors.join('; ')}`)
  }
  const { trainRows, testRows, trainGroupCount, testGroupCount } = splitRows(
    rows,
    config.testSize ?? 0.25,
    config.randomSeed ?? 7,
    config.splitGroupByReviewId,
  )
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
  const artifact = buildArtifact(config, featureNames, weights, intercept, means, standardDeviations, evaluation, trainRows, testRows, { trainGroupCount, testGroupCount })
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
    { reviewId: 'review-001', label: 'genuine', reviewText: 'The headphones fit well and the battery lasted through travel', review_length_score: 20, repetition_score: 10, promotional_language_score: 0, capitalization_score: 0, punctuation_score: 0, spam_link_score: 0, generic_language_score: 10, poor_text_quality_score: 15 },
    { reviewId: 'review-002', label: 'likely_fake', reviewText: 'Buy now today and get the best ever deal guaranteed', review_length_score: 25, repetition_score: 70, promotional_language_score: 100, capitalization_score: 0, punctuation_score: 10, spam_link_score: 0, generic_language_score: 70, poor_text_quality_score: 90 },
    { reviewId: 'review-003', label: 'suspicious', reviewText: 'The product seemed fine but the review pattern looked unusual and repeated quickly', review_length_score: 30, repetition_score: 50, promotional_language_score: 20, capitalization_score: 0, punctuation_score: 0, spam_link_score: 0, generic_language_score: 25, poor_text_quality_score: 50 },
  ]
}

function parseCliArgs(args: string[]) {
  const parsed: Record<string, string | boolean> = {}
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]
    if (!value.startsWith('--')) continue
    const key = value.slice(2)
    const next = args[index + 1]
    if (next && !next.startsWith('--')) {
      parsed[key] = next
      index += 1
    } else {
      parsed[key] = true
    }
  }
  return parsed
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cliArgs = parseCliArgs(process.argv.slice(2))
  const inputPath =
    typeof cliArgs.input === 'string'
      ? cliArgs.input
      : process.env.ML_TRAINING_INPUT_PATH ?? path.resolve('scripts/tests/ml-training-pipeline-fixture.csv')
  const outputPath =
    typeof cliArgs.output === 'string'
      ? cliArgs.output
      : process.env.ML_TRAINING_OUTPUT_PATH ?? path.resolve('artifacts/ml-model.json')
  const modelVersion =
    typeof cliArgs['model-version'] === 'string'
      ? cliArgs['model-version']
      : process.env.ML_TRAINING_MODEL_VERSION ?? 'reviewguard-ml-logreg-v0.1.0'
  const randomSeed = Number.parseInt(
    typeof cliArgs['random-seed'] === 'string'
      ? cliArgs['random-seed']
      : process.env.ML_TRAINING_RANDOM_SEED ?? '7',
    10,
  )
  const classificationThreshold = Number.parseFloat(
    typeof cliArgs.threshold === 'string'
      ? cliArgs.threshold
      : process.env.ML_TRAINING_THRESHOLD ?? '0.5',
  )
  const requireRealDataset =
    cliArgs['require-real-dataset'] === true ||
    process.env.ML_TRAINING_REQUIRE_REAL_DATASET === 'true'

  const artifact = trainMlPipeline({
    inputPath,
    outputPath,
    modelVersion,
    randomSeed,
    classificationThreshold,
    requireRealDataset,
    dataClassification: requireRealDataset
      ? 'PRODUCTION/REAL LABELLED DATA'
      : 'TEST/SMOKE DATA ONLY',
    trainingDataType: requireRealDataset
      ? 'real_labelled_dataset'
      : 'test_fixture',
  })

  console.log(JSON.stringify({ artifactPath: outputPath, artifact }, null, 2))
}
