import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

type Label = 'genuine' | 'likely_fake'

interface OttRow {
  reviewId: string
  label: Label
  reviewText: string
  productId: string
}

interface SparseValue {
  index: number
  value: number
}

interface ModelArtifact {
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
  trainingMetadata: {
    datasetName: string
    datasetDomain: string
    dataClassification: string
    trainingDataType: string
    sourceFile: string
    randomSeed: number
    splitStrategy: string
    testFraction: number
    trainSampleCount: number
    testSampleCount: number
    trainGroupCount: number
    testGroupCount: number
    trainLabelDistribution: Record<string, number>
    testLabelDistribution: Record<string, number>
    limitations: string[]
  }
  evaluation: {
    accuracy: number
    precision: number
    recall: number
    f1: number
    rocAuc: number
    sampleCount: number
    confusionMatrix: {
      trueNegative: number
      falsePositive: number
      falseNegative: number
      truePositive: number
    }
  }
}

const INPUT_PATH = path.resolve('data/processed/ott-reviewguard.csv')
const OUTPUT_PATH = path.resolve('artifacts/reviewguard-ott-tfidf-logreg-v1.json')
const MODEL_VERSION = 'reviewguard-ott-tfidf-logreg-v1.0.0'

const RANDOM_SEED = 17
const TEST_FRACTION = 0.25
const MIN_DOCUMENT_FREQUENCY = 3
const MAX_FEATURES = 2500
const EPOCHS = 45
const INITIAL_LEARNING_RATE = 0.08
const L2 = 0.0001
const CLASSIFICATION_THRESHOLD = 0.5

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

function createSeededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function parseCsvRecords(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]

    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        field += character
      }
      continue
    }

    if (character === '"') {
      quoted = true
    } else if (character === ',') {
      row.push(field)
      field = ''
    } else if (character === '\n') {
      row.push(field.replace(/\r$/, ''))
      rows.push(row)
      row = []
      field = ''
    } else {
      field += character
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\r$/, ''))
    rows.push(row)
  }

  return rows.filter((values) => values.some((value) => value.length > 0))
}

function readOttRows(): OttRow[] {
  const records = parseCsvRecords(readFileSync(INPUT_PATH, 'utf8'))
  if (records.length < 2) throw new Error('OTT dataset has no data rows')

  const headers = records[0].map((header) => header.trim())
  const required = ['review_id', 'label', 'review_text', 'product_id']
  const missing = required.filter((header) => !headers.includes(header))
  if (missing.length) throw new Error(`OTT dataset is missing columns: ${missing.join(', ')}`)

  const rows = records.slice(1).map((values) => {
    const record = Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']))
    const label = record.label?.trim().toLowerCase()

    if (label !== 'genuine' && label !== 'likely_fake') {
      throw new Error(`Unsupported label in OTT dataset: ${record.label}`)
    }

    return {
      reviewId: record.review_id.trim(),
      label,
      reviewText: record.review_text,
      productId: record.product_id.trim() || 'unknown-product',
    } satisfies OttRow
  })

  const uniqueIds = new Set(rows.map((row) => row.reviewId))
  if (uniqueIds.size !== rows.length) throw new Error('Duplicate review IDs detected in OTT dataset')

  return rows
}

function labelDistribution(rows: OttRow[]) {
  return rows.reduce<Record<string, number>>((distribution, row) => {
    distribution[row.label] = (distribution[row.label] ?? 0) + 1
    return distribution
  }, {})
}

function groupAwareSplit(rows: OttRow[], testFraction: number, seed: number) {
  const groups = new Map<string, OttRow[]>()
  for (const row of rows) {
    const group = groups.get(row.productId) ?? []
    group.push(row)
    groups.set(row.productId, group)
  }

  const random = createSeededRandom(seed)
  const shuffledGroups = [...groups.entries()]
    .map(([productId, groupRows]) => ({ productId, groupRows, sortKey: random() }))
    .sort((left, right) => left.sortKey - right.sortKey)

  const targetTestSize = Math.max(1, Math.round(rows.length * testFraction))
  const testGroups = new Set<string>()
  let testCount = 0

  for (const group of shuffledGroups) {
    if (testCount >= targetTestSize) break
    testGroups.add(group.productId)
    testCount += group.groupRows.length
  }

  const trainRows = rows.filter((row) => !testGroups.has(row.productId))
  const testRows = rows.filter((row) => testGroups.has(row.productId))

  const trainLabels = labelDistribution(trainRows)
  const testLabels = labelDistribution(testRows)

  for (const label of ['genuine', 'likely_fake']) {
    if ((trainLabels[label] ?? 0) === 0 || (testLabels[label] ?? 0) === 0) {
      throw new Error(`Group-aware split lost class "${label}" from train or test set`)
    }
  }

  const trainGroups = new Set(trainRows.map((row) => row.productId))
  const testGroupSet = new Set(testRows.map((row) => row.productId))

  for (const group of trainGroups) {
    if (testGroupSet.has(group)) throw new Error(`Group leakage detected for product: ${group}`)
  }

  return {
    trainRows,
    testRows,
    trainGroupCount: trainGroups.size,
    testGroupCount: testGroupSet.size,
  }
}

function tokens(text: string) {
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
  const unigrams = tokens(text)
  const values = [...unigrams]

  for (let index = 0; index < unigrams.length - 1; index += 1) {
    values.push(`${unigrams[index]}__${unigrams[index + 1]}`)
  }

  return values
}

function buildVectorizer(trainRows: OttRow[]) {
  const documentFrequency = new Map<string, number>()

  for (const row of trainRows) {
    const uniqueTerms = new Set(ngrams(row.reviewText))
    for (const term of uniqueTerms) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1)
    }
  }

  const maximumDocumentFrequency = Math.floor(trainRows.length * 0.95)

  const vocabulary = [...documentFrequency.entries()]
    .filter(([, frequency]) =>
      frequency >= MIN_DOCUMENT_FREQUENCY &&
      frequency <= maximumDocumentFrequency
    )
    .sort((left, right) => {
      if (right[1] !== left[1]) return right[1] - left[1]
      return left[0].localeCompare(right[0])
    })
    .slice(0, MAX_FEATURES)
    .map(([term]) => term)

  if (vocabulary.length < 100) {
    throw new Error(`Vocabulary is unexpectedly small: ${vocabulary.length}`)
  }

  const termToIndex = new Map(vocabulary.map((term, index) => [term, index]))
  const idf = vocabulary.map((term) => {
    const frequency = documentFrequency.get(term) ?? 0
    return Math.log((1 + trainRows.length) / (1 + frequency)) + 1
  })

  return { vocabulary, termToIndex, idf }
}

function vectorize(
  text: string,
  termToIndex: Map<string, number>,
  idf: number[],
): SparseValue[] {
  const counts = new Map<number, number>()

  for (const term of ngrams(text)) {
    const index = termToIndex.get(term)
    if (index === undefined) continue
    counts.set(index, (counts.get(index) ?? 0) + 1)
  }

  const sparse: SparseValue[] = []

  for (const [index, count] of counts) {
    const tf = 1 + Math.log(count)
    sparse.push({ index, value: tf * (idf[index] ?? 1) })
  }

  const norm = Math.sqrt(sparse.reduce((sum, item) => sum + item.value * item.value, 0))
  if (norm > 0) {
    for (const item of sparse) item.value /= norm
  }

  return sparse.sort((left, right) => left.index - right.index)
}

function score(weights: Float64Array, intercept: number, vector: SparseValue[]) {
  let value = intercept
  for (const item of vector) value += weights[item.index] * item.value
  return value
}

function shuffledIndices(length: number, seed: number) {
  const random = createSeededRandom(seed)
  const indices = Array.from({ length }, (_, index) => index)

  for (let index = indices.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1))
    ;[indices[index], indices[swapIndex]] = [indices[swapIndex], indices[index]]
  }

  return indices
}

function trainLogisticRegression(
  vectors: SparseValue[][],
  labels: number[],
  featureCount: number,
) {
  const weights = new Float64Array(featureCount)
  let intercept = 0

  for (let epoch = 0; epoch < EPOCHS; epoch += 1) {
    const learningRate = INITIAL_LEARNING_RATE / (1 + epoch * 0.04)
    const decay = Math.max(0, 1 - learningRate * L2)

    for (let index = 0; index < weights.length; index += 1) {
      weights[index] *= decay
    }

    const order = shuffledIndices(vectors.length, RANDOM_SEED + epoch * 101)

    for (const rowIndex of order) {
      const probability = sigmoid(score(weights, intercept, vectors[rowIndex]))
      const error = probability - labels[rowIndex]

      for (const item of vectors[rowIndex]) {
        weights[item.index] -= learningRate * error * item.value
      }

      intercept -= learningRate * error
    }
  }

  return { weights, intercept }
}

function probabilitiesFor(
  vectors: SparseValue[][],
  weights: Float64Array,
  intercept: number,
) {
  return vectors.map((vector) => sigmoid(score(weights, intercept, vector)))
}

function rocAuc(labels: number[], probabilities: number[]) {
  const pairs = probabilities.map((probability, index) => ({
    probability,
    label: labels[index],
  }))
  pairs.sort((left, right) => left.probability - right.probability)

  let rankSum = 0
  let rank = 1

  for (let index = 0; index < pairs.length;) {
    let end = index + 1
    while (
      end < pairs.length &&
      pairs[end].probability === pairs[index].probability
    ) {
      end += 1
    }

    const averageRank = (rank + (rank + end - index - 1)) / 2
    const positivesInTie = pairs
      .slice(index, end)
      .filter((pair) => pair.label === 1).length
    rankSum += positivesInTie * averageRank

    rank += end - index
    index = end
  }

  const positives = labels.filter((label) => label === 1).length
  const negatives = labels.length - positives
  if (!positives || !negatives) return 0.5

  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives)
}

function evaluate(labels: number[], probabilities: number[]) {
  let truePositive = 0
  let trueNegative = 0
  let falsePositive = 0
  let falseNegative = 0

  probabilities.forEach((probability, index) => {
    const prediction = probability >= CLASSIFICATION_THRESHOLD ? 1 : 0
    const label = labels[index]

    if (prediction === 1 && label === 1) truePositive += 1
    else if (prediction === 0 && label === 0) trueNegative += 1
    else if (prediction === 1 && label === 0) falsePositive += 1
    else falseNegative += 1
  })

  const accuracy = (truePositive + trueNegative) / Math.max(1, labels.length)
  const precision = truePositive / Math.max(1, truePositive + falsePositive)
  const recall = truePositive / Math.max(1, truePositive + falseNegative)
  const f1 = (2 * precision * recall) / Math.max(1e-12, precision + recall)

  return {
    accuracy: round(accuracy),
    precision: round(precision),
    recall: round(recall),
    f1: round(f1),
    rocAuc: round(rocAuc(labels, probabilities)),
    sampleCount: labels.length,
    confusionMatrix: {
      trueNegative,
      falsePositive,
      falseNegative,
      truePositive,
    },
  }
}

function main() {
  const rows = readOttRows()

  if (rows.length !== 1600) {
    throw new Error(`Expected 1600 OTT reviews, received ${rows.length}`)
  }

  const distribution = labelDistribution(rows)
  if ((distribution.genuine ?? 0) !== 800 || (distribution.likely_fake ?? 0) !== 800) {
    throw new Error(`Unexpected label distribution: ${JSON.stringify(distribution)}`)
  }

  const split = groupAwareSplit(rows, TEST_FRACTION, RANDOM_SEED)
  const vectorizer = buildVectorizer(split.trainRows)

  const trainVectors = split.trainRows.map((row) =>
    vectorize(row.reviewText, vectorizer.termToIndex, vectorizer.idf)
  )
  const testVectors = split.testRows.map((row) =>
    vectorize(row.reviewText, vectorizer.termToIndex, vectorizer.idf)
  )

  const trainLabels = split.trainRows.map((row) => row.label === 'likely_fake' ? 1 : 0)
  const testLabels = split.testRows.map((row) => row.label === 'likely_fake' ? 1 : 0)

  const model = trainLogisticRegression(
    trainVectors,
    trainLabels,
    vectorizer.vocabulary.length,
  )

  const testProbabilities = probabilitiesFor(testVectors, model.weights, model.intercept)
  const evaluation = evaluate(testLabels, testProbabilities)

  const artifact: ModelArtifact = {
    modelType: 'tfidf_logistic_regression',
    modelVersion: MODEL_VERSION,
    classificationThreshold: CLASSIFICATION_THRESHOLD,
    positiveClass: 'likely_fake',
    vectorizer: {
      ngramRange: [1, 2],
      minDocumentFrequency: MIN_DOCUMENT_FREQUENCY,
      maxFeatures: MAX_FEATURES,
      vocabulary: vectorizer.vocabulary,
      idf: vectorizer.idf.map((value) => round(value)),
      l2Normalize: true,
    },
    coefficients: Array.from(model.weights, (value) => round(value)),
    intercept: round(model.intercept),
    trainingMetadata: {
      datasetName: 'Ott Deceptive Opinion Spam Corpus',
      datasetDomain: 'hotel reviews',
      dataClassification: 'INDEPENDENT PUBLIC LABELLED DATASET',
      trainingDataType: 'independent_public_dataset',
      sourceFile: 'data/processed/ott-reviewguard.csv',
      randomSeed: RANDOM_SEED,
      splitStrategy: 'group-aware holdout by product_id/hotel',
      testFraction: TEST_FRACTION,
      trainSampleCount: split.trainRows.length,
      testSampleCount: split.testRows.length,
      trainGroupCount: split.trainGroupCount,
      testGroupCount: split.testGroupCount,
      trainLabelDistribution: labelDistribution(split.trainRows),
      testLabelDistribution: labelDistribution(split.testRows),
      limitations: [
        'The corpus contains hotel reviews, while ReviewGuard targets broader e-commerce reviews.',
        'Only review text is used as a predictive input; product_id is used only for leakage-resistant splitting.',
        'Dataset polarity and source columns are intentionally excluded from predictive features.',
        'This model is a research baseline and must not be described as proof that a review is fraudulent.',
      ],
    },
    evaluation,
  }

  mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true })
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8')

  console.log(`Dataset rows: ${rows.length}`)
  console.log(`Overall labels: ${JSON.stringify(distribution)}`)
  console.log(`Train rows: ${split.trainRows.length}`)
  console.log(`Test rows: ${split.testRows.length}`)
  console.log(`Train groups: ${split.trainGroupCount}`)
  console.log(`Test groups: ${split.testGroupCount}`)
  console.log(`Vocabulary size: ${vectorizer.vocabulary.length}`)
  console.log(`Accuracy: ${evaluation.accuracy}`)
  console.log(`Precision: ${evaluation.precision}`)
  console.log(`Recall: ${evaluation.recall}`)
  console.log(`F1: ${evaluation.f1}`)
  console.log(`ROC-AUC: ${evaluation.rocAuc}`)
  console.log(`Confusion matrix: ${JSON.stringify(evaluation.confusionMatrix)}`)
  console.log(`Artifact: ${OUTPUT_PATH}`)
}

main()