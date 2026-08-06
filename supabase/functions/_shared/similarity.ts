export const SIMILARITY_MODEL_VERSION = 'reviewguard-similarity-v1.0.0'

export interface SimilarityThresholds {
  exact: number
  nearDuplicate: number
  templated: number
  matchLimit: number
}

export interface SimilarityCandidate {
  reviewId: string
  productId: string
  userId: string
  normalizedText: string
  databaseSimilarity: number
  sameProduct: boolean
  sameReviewer: boolean
}

export interface SimilarityMatch {
  sourceReviewId: string
  matchedReviewId: string
  similarityScore: number
  matchType: 'exact' | 'near_duplicate' | 'templated' | 'cross_product_duplicate'
  matchingEvidence: {
    matchingPhraseCount: number
    tokenOverlap: number
    trigramSimilarity: number
    sameProduct: boolean
    sameReviewer: boolean
    sharedPhrases: string[]
  }
}

const round = (value: number) => Math.round(Math.max(0, Math.min(100, value)) * 100) / 100

export function normalizeReviewText(value: string) {
  return value.toLowerCase()
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[—–]/g, '-').replace(/…/g, '.')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/([!?.,])\1+/g, '$1')
    .replace(/\s+/g, ' ').trim()
}

export function containsSpamLink(value: string) {
  return /(?:https?:\/\/|www\.)\S+/i.test(value)
}

export async function hashNormalizedReview(value: string) {
  const bytes = new TextEncoder().encode(normalizeReviewText(value))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

const tokens = (value: string) => normalizeReviewText(value).match(/[\p{L}\p{N}]+/gu) || []
const trigrams = (value: string) => {
  const padded = `  ${normalizeReviewText(value)} `
  return new Set(Array.from({ length: Math.max(0, padded.length - 2) }, (_, index) => padded.slice(index, index + 3)))
}
const overlap = (left: Set<string>, right: Set<string>) => {
  if (!left.size || !right.size) return 0
  const common = [...left].filter(value => right.has(value)).length
  return common / new Set([...left, ...right]).size
}
const phrases = (value: string) => {
  const values = tokens(value)
  return new Set(values.slice(0, -2).map((_, index) => values.slice(index, index + 3).join(' ')))
}

export function localSimilarityEvidence(left: string, right: string) {
  const leftTokens = new Set(tokens(left).filter(token => token.length > 2))
  const rightTokens = new Set(tokens(right).filter(token => token.length > 2))
  const leftPhrases = phrases(left)
  const rightPhrases = phrases(right)
  const sharedPhrases = [...leftPhrases].filter(value => rightPhrases.has(value)).slice(0, 5)
  return {
    matchingPhraseCount: [...leftPhrases].filter(value => rightPhrases.has(value)).length,
    tokenOverlap: round(overlap(leftTokens, rightTokens) * 100),
    trigramSimilarity: round(overlap(trigrams(left), trigrams(right)) * 100),
    sharedPhrases,
  }
}

export function buildSimilarityMatches(source: { id: string; productId: string; userId: string; normalizedText: string }, candidates: SimilarityCandidate[], thresholds: SimilarityThresholds) {
  return candidates.map(candidate => {
    const evidence = localSimilarityEvidence(source.normalizedText, candidate.normalizedText)
    const exact = source.normalizedText.length > 0 && source.normalizedText === candidate.normalizedText
    const score = exact ? 100 : round(Math.max(candidate.databaseSimilarity, evidence.trigramSimilarity * .7 + evidence.tokenOverlap * .3))
    if (score < thresholds.templated) return null
    const matchType: SimilarityMatch['matchType'] = exact ? 'exact'
      : !candidate.sameProduct && score >= thresholds.nearDuplicate ? 'cross_product_duplicate'
        : score >= thresholds.nearDuplicate ? 'near_duplicate' : 'templated'
    const [sourceReviewId, matchedReviewId] = [source.id, candidate.reviewId].sort()
    return { sourceReviewId, matchedReviewId, similarityScore: score, matchType, matchingEvidence: {
      ...evidence, sameProduct: candidate.sameProduct, sameReviewer: candidate.sameReviewer,
    } } satisfies SimilarityMatch
  }).filter((match): match is SimilarityMatch => Boolean(match))
    .sort((left, right) => right.similarityScore - left.similarityScore)
    .slice(0, thresholds.matchLimit)
}
