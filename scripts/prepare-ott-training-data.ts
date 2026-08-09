import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { extractReviewFeatures } from '../supabase/functions/_shared/feature-extractor.ts'

interface OttRow {
  review_id: string
  label: string
  review_text: string
  product_id: string
  polarity: string
  source: string
}

const INPUT_PATH = path.resolve('data/processed/ott-reviewguard.csv')
const OUTPUT_PATH = path.resolve('data/processed/ott-reviewguard-features.csv')

const OUTPUT_HEADERS = [
  'reviewId',
  'label',
  'reviewTitle',
  'reviewText',
  'rating',
  'isVerifiedPurchase',
  'review_length_score',
  'repetition_score',
  'promotional_language_score',
  'capitalization_score',
  'punctuation_score',
  'spam_link_score',
  'generic_language_score',
  'poor_text_quality_score',
]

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
  if (records.length < 2) throw new Error('OTT input CSV has no data rows')

  const headers = records[0].map((header) => header.trim())
  const required = ['review_id', 'label', 'review_text', 'product_id', 'polarity', 'source']
  const missing = required.filter((name) => !headers.includes(name))
  if (missing.length) {
    throw new Error(`OTT input CSV is missing columns: ${missing.join(', ')}`)
  }

  return records.slice(1).map((values) => {
    const record = Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']))
    return {
      review_id: record.review_id,
      label: record.label,
      review_text: record.review_text,
      product_id: record.product_id,
      polarity: record.polarity,
      source: record.source,
    }
  })
}

function csvLine(values: Array<string | number | boolean>) {
  return values.map((value) => String(value)).join(',')
}

const rows = readOttRows()

const labelCounts = rows.reduce<Record<string, number>>((counts, row) => {
  counts[row.label] = (counts[row.label] ?? 0) + 1
  return counts
}, {})

if (rows.length !== 1600) {
  throw new Error(`Expected 1600 OTT reviews, received ${rows.length}`)
}

if ((labelCounts.genuine ?? 0) !== 800 || (labelCounts.likely_fake ?? 0) !== 800) {
  throw new Error(`Unexpected label distribution: ${JSON.stringify(labelCounts)}`)
}

const outputLines = [OUTPUT_HEADERS.join(',')]

for (const row of rows) {
  const features = extractReviewFeatures({
    review: {
      text: row.review_text,
      title: '',
      rating: 3,
      isVerifiedPurchase: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    product: {
      id: row.product_id || 'ott-hotel',
      name: row.product_id || 'hotel',
    },
    reviewer: {
      createdAt: '2025-01-01T00:00:00.000Z',
      credibilityScore: 50,
    },
    reviewerHistory: [],
    productHistory: [],
    now: '2026-01-01T00:00:00.000Z',
  })

  outputLines.push(
    csvLine([
      row.review_id,
      row.label,
      '',
      '',
      0,
      false,
      features.reviewLengthScore,
      features.repetitionScore,
      features.promotionalLanguageScore,
      features.capitalizationScore,
      features.punctuationScore,
      features.spamLinkScore,
      features.genericLanguageScore,
      features.poorTextQualityScore,
    ]),
  )
}

mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true })
writeFileSync(OUTPUT_PATH, `${outputLines.join('\n')}\n`, 'utf8')

console.log(`Prepared ${rows.length} OTT reviews`)
console.log(`Label counts: ${JSON.stringify(labelCounts)}`)
console.log(`Feature columns: ${OUTPUT_HEADERS.length - 6}`)
console.log(`Output: ${OUTPUT_PATH}`)