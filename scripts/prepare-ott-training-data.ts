import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { extractReviewTextFeatures } from '../supabase/functions/_shared/feature-extractor.ts'
import {
  APPROVED_TEXT_FEATURE_NAMES,
  parseCsvRecords,
  trainMlPipeline,
} from './train-ml-pipeline.ts'

interface OttRow {
  review_id: string
  label: string
  review_text: string
  product_id: string
}

const INPUT_PATH = path.resolve('data/processed/ott-reviewguard.csv')
const TRAINING_PATH = path.resolve('data/processed/ott-reviewguard-features.csv')
const ARTIFACT_PATH = path.resolve('artifacts/reviewguard-ott-text-features-logreg-v1.json')
const BUNDLED_ARTIFACT_PATH = path.resolve('supabase/functions/_shared/models/reviewguard-ott-text-features-logreg-v1.json')
const MODEL_VERSION = 'reviewguard-ott-text-features-logreg-v1.0.0'

const OUTPUT_HEADERS = ['reviewId', 'label', 'reviewText', ...APPROVED_TEXT_FEATURE_NAMES]

function readOttRows(): OttRow[] {
  const records = parseCsvRecords(readFileSync(INPUT_PATH, 'utf8'))
  if (records.length < 2) throw new Error('OTT input CSV has no data rows')

  const headers = records[0].map(header => header.trim())
  const required = ['review_id', 'label', 'review_text', 'product_id', 'polarity', 'source']
  const missing = required.filter(name => !headers.includes(name))
  if (missing.length) throw new Error(`OTT input CSV is missing columns: ${missing.join(', ')}`)

  return records.slice(1).map((values, rowIndex) => {
    if (values.length !== headers.length) {
      throw new Error(`OTT input row ${rowIndex + 2} has ${values.length} fields; expected ${headers.length}`)
    }
    const record = Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']))
    return {
      review_id: record.review_id.trim(),
      label: record.label.trim().toLowerCase(),
      review_text: record.review_text,
      product_id: record.product_id.trim(),
    }
  })
}

function csvField(value: string | number) {
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function csvLine(values: Array<string | number>) {
  return values.map(csvField).join(',')
}

const rows = readOttRows()
const labelCounts = rows.reduce<Record<string, number>>((counts, row) => {
  counts[row.label] = (counts[row.label] ?? 0) + 1
  return counts
}, {})

if (rows.length !== 1600) throw new Error(`Expected 1600 OTT reviews, received ${rows.length}`)
if ((labelCounts.genuine ?? 0) !== 800 || (labelCounts.likely_fake ?? 0) !== 800) {
  throw new Error(`Unexpected label distribution: ${JSON.stringify(labelCounts)}`)
}
if (new Set(rows.map(row => row.review_id)).size !== rows.length) {
  throw new Error('Duplicate review IDs detected in OTT dataset')
}
if (rows.some(row => !row.review_text.trim())) throw new Error('OTT dataset contains an empty review')
if (rows.some(row => !row.product_id)) throw new Error('OTT dataset contains a missing hotel/product group')

const outputLines = [OUTPUT_HEADERS.join(',')]
for (const row of rows) {
  const features = extractReviewTextFeatures({ text: row.review_text })
  outputLines.push(csvLine([
    row.review_id,
    row.label,
    row.review_text,
    features.reviewLengthScore,
    features.repetitionScore,
    features.promotionalLanguageScore,
    features.capitalizationScore,
    features.punctuationScore,
    features.spamLinkScore,
    features.genericLanguageScore,
    features.poorTextQualityScore,
  ]))
}

mkdirSync(path.dirname(TRAINING_PATH), { recursive: true })
writeFileSync(TRAINING_PATH, `${outputLines.join('\n')}\n`, 'utf8')

const artifact = trainMlPipeline({
  inputPath: TRAINING_PATH,
  outputPath: ARTIFACT_PATH,
  modelVersion: MODEL_VERSION,
  testSize: 0.25,
  randomSeed: 17,
  classificationThreshold: 0.5,
  requireRealDataset: true,
  dataClassification: 'INDEPENDENT PUBLIC LABELLED DATASET',
  trainingDataType: 'independent_public_dataset',
  splitGroupByReviewId: Object.fromEntries(rows.map(row => [row.review_id, row.product_id])),
  trainingMetadata: {
    datasetName: 'Ott Deceptive Opinion Spam Corpus',
    datasetDomain: 'hotel reviews',
    sourceFile: 'data/processed/ott-reviewguard.csv',
    splitStrategy: 'group-aware holdout by product_id/hotel',
    limitations: [
      'The corpus contains hotel reviews, while ReviewGuard targets broader e-commerce reviews.',
      'Only eight ReviewGuard text-derived scores are predictive inputs; product_id is used only for splitting.',
      'Dataset polarity and source columns are excluded from predictive features.',
    ],
  },
})

mkdirSync(path.dirname(BUNDLED_ARTIFACT_PATH), { recursive: true })
copyFileSync(ARTIFACT_PATH, BUNDLED_ARTIFACT_PATH)

console.log(`Prepared ${rows.length} OTT reviews`)
console.log(`Label counts: ${JSON.stringify(labelCounts)}`)
console.log(`Feature columns: ${APPROVED_TEXT_FEATURE_NAMES.length}`)
console.log(`Training dataset: ${TRAINING_PATH}`)
console.log(`Artifact: ${ARTIFACT_PATH}`)
console.log(JSON.stringify({ modelVersion: artifact.modelVersion, trainingMetadata: artifact.trainingMetadata, evaluation: artifact.evaluation }, null, 2))
