import type { FeatureAnalysis, RiskSeverity } from './feature-extractor.ts'

export type Prediction = 'genuine' | 'suspicious' | 'likely_fake'
export interface ClassifierSettings {
  genuineMaxProbability: number
  suspiciousMaxProbability: number
  likelyFakeMinProbability: number
  ruleWeights: Record<string, number>
}
export interface FeatureContribution { key: string; score: number; weight: number; contribution: number }
export interface DeterministicSignal { name: string; severity: RiskSeverity; description: string; evidence: string; contribution: number }
export interface ClassificationResult {
  modelPrediction: Prediction
  modelProbability: number
  modelConfidence: number
  riskLevel: RiskSeverity
  detectedSignals: DeterministicSignal[]
  featureContributions: FeatureContribution[]
  classifierModelVersion: string
  ruleScore: number
  textRiskScore: number
  behaviourRiskScore: number
  similarityRiskScore: number
  productAnomalyScore: number
}

export const CLASSIFIER_MODEL_VERSION = 'reviewguard-rules-v1.1.0'
export const DEFAULT_RULE_WEIGHTS: Record<string, number> = {
  promotionalLanguage: 6, genericLanguage: 4, repetition: 6, ratingSentimentMismatch: 7,
  spamLinks: 5, capitalizationPunctuation: 3, productIrrelevance: 4, poorTextQuality: 3,
  newAccount: 5, rapidFrequency: 8, extremeRatingHistory: 5, unverifiedPurchase: 6,
  crossProductDuplicates: 6, lowReviewerCredibility: 4, duplicateSimilarity: 8,
  productBurst: 8, ratingManipulation: 6, abnormalVerifiedRatio: 6,
}
export const DEFAULT_CLASSIFIER_SETTINGS: ClassifierSettings = {
  genuineMaxProbability: 30, suspiciousMaxProbability: 60, likelyFakeMinProbability: 61,
  ruleWeights: DEFAULT_RULE_WEIGHTS,
}

const clamp = (value: number) => Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0))
const round = (value: number) => Math.round(value * 100) / 100
const severityFor = (score: number): RiskSeverity => score >= 70 ? 'high' : score >= 40 ? 'medium' : 'low'

export function validateClassifierSettings(settings: ClassifierSettings) {
  const { genuineMaxProbability: genuine, suspiciousMaxProbability: suspicious, likelyFakeMinProbability: fake } = settings
  return Number.isInteger(genuine) && Number.isInteger(suspicious) && Number.isInteger(fake) &&
    genuine >= 0 && genuine < suspicious && fake === suspicious + 1 && fake <= 100 &&
    Object.entries(DEFAULT_RULE_WEIGHTS).every(([key]) => Number.isFinite(settings.ruleWeights[key] ?? DEFAULT_RULE_WEIGHTS[key]) && (settings.ruleWeights[key] ?? DEFAULT_RULE_WEIGHTS[key]) >= 0)
}

export function calculateReviewRisk(features: FeatureAnalysis, supplied: ClassifierSettings = DEFAULT_CLASSIFIER_SETTINGS): ClassificationResult {
  if (!validateClassifierSettings(supplied)) throw new Error('Invalid classification settings')
  const weights = { ...DEFAULT_RULE_WEIGHTS, ...supplied.ruleWeights }
  const scores: Record<string, number> = {
    promotionalLanguage: features.promotionalLanguageScore,
    genericLanguage: features.genericLanguageScore,
    repetition: features.repetitionScore,
    ratingSentimentMismatch: features.ratingSentimentMismatchScore,
    spamLinks: features.spamLinkScore,
    capitalizationPunctuation: Math.max(features.capitalizationScore, features.punctuationScore),
    productIrrelevance: 100 - features.productRelevanceScore,
    poorTextQuality: features.poorTextQualityScore,
    newAccount: features.accountAgeRiskScore,
    rapidFrequency: features.reviewFrequencyScore,
    extremeRatingHistory: features.ratingExtremityScore,
    unverifiedPurchase: features.unverifiedPurchaseRiskScore,
    crossProductDuplicates: features.crossProductDuplicateScore,
    lowReviewerCredibility: 100 - features.reviewerCredibilityScore,
    duplicateSimilarity: Math.max(features.exactDuplicateScore, features.nearDuplicateScore),
    productBurst: features.productReviewBurstScore,
    ratingManipulation: features.ratingManipulationScore,
    abnormalVerifiedRatio: features.abnormalVerifiedRatioScore,
  }
  const featureContributions = Object.entries(scores).map(([key, rawScore]) => {
    const score = clamp(rawScore)
    const weight = clamp(weights[key] ?? 0)
    return { key, score: round(score), weight: round(weight), contribution: round(score * weight / 100) }
  })
  const weightTotal = featureContributions.reduce((sum, item) => sum + item.weight, 0)
  const weightedTotal = featureContributions.reduce((sum, item) => sum + item.contribution, 0)
  let modelProbability = Math.round(clamp(weightTotal ? weightedTotal * 100 / weightTotal : 0))
  const similarityKeys = new Set(['duplicateSimilarity', 'crossProductDuplicates'])
  const nonSimilarity = featureContributions.filter(item => !similarityKeys.has(item.key))
  const nonSimilarityWeight = nonSimilarity.reduce((sum, item) => sum + item.weight, 0)
  const nonSimilarityProbability = clamp(nonSimilarityWeight ? nonSimilarity.reduce((sum, item) => sum + item.contribution, 0) * 100 / nonSimilarityWeight : 0)
  if (modelProbability >= supplied.likelyFakeMinProbability && nonSimilarityProbability <= supplied.genuineMaxProbability) {
    modelProbability = supplied.suspiciousMaxProbability
  }
  const modelPrediction: Prediction = modelProbability <= supplied.genuineMaxProbability ? 'genuine'
    : modelProbability <= supplied.suspiciousMaxProbability ? 'suspicious' : 'likely_fake'
  const nearestBoundaryDistance = Math.min(
    Math.abs(modelProbability - supplied.genuineMaxProbability),
    Math.abs(modelProbability - supplied.likelyFakeMinProbability),
  )
  const materialSignals = featureContributions.filter(item => item.score >= 35 && item.contribution >= 1)
  const evidenceQuality = Math.min(24, materialSignals.length * 4)
  const boundaryCertainty = Math.min(26, nearestBoundaryDistance * 1.5)
  const lowRiskCertainty = modelProbability <= 12 ? 14 : 0
  const modelConfidence = Math.round(clamp(48 + evidenceQuality + boundaryCertainty + lowRiskCertainty))
  const contributionFor = (keys: string[], totalWeight: number) => round(clamp(featureContributions.filter(item => keys.includes(item.key)).reduce((sum, item) => sum + item.contribution, 0) * 100 / totalWeight))
  const textRiskScore = contributionFor(['promotionalLanguage', 'genericLanguage', 'repetition', 'ratingSentimentMismatch', 'spamLinks', 'capitalizationPunctuation', 'productIrrelevance', 'poorTextQuality'], 40)
  const behaviourRiskScore = contributionFor(['newAccount', 'rapidFrequency', 'extremeRatingHistory', 'unverifiedPurchase', 'crossProductDuplicates', 'lowReviewerCredibility'], 35)
  const similarityRiskScore = round(clamp(Math.max(features.exactDuplicateScore, features.nearDuplicateScore, features.crossProductDuplicateScore)))
  const productAnomalyScore = contributionFor(['duplicateSimilarity', 'productBurst', 'ratingManipulation', 'abnormalVerifiedRatio'], 25)
  const ruleEvidence = new Map(features.detectedRules.map(rule => [rule.name.toLowerCase(), rule.evidence]))
  const friendlyNames: Record<string, string> = {
    promotionalLanguage: 'Promotional wording', genericLanguage: 'Generic language', repetition: 'Repeated wording',
    ratingSentimentMismatch: 'Rating and sentiment mismatch', spamLinks: 'Spam link pattern',
    capitalizationPunctuation: 'Unnatural emphasis', productIrrelevance: 'Limited product relevance', poorTextQuality: 'Limited text quality',
    newAccount: 'New account pattern', rapidFrequency: 'Rapid review frequency', extremeRatingHistory: 'Extreme rating history',
    unverifiedPurchase: 'Unverified purchase pattern', crossProductDuplicates: 'Duplicate reviews across products',
    lowReviewerCredibility: 'Low reviewer credibility', duplicateSimilarity: 'Duplicate or near-duplicate text',
    productBurst: 'Product review burst', ratingManipulation: 'Recent rating concentration', abnormalVerifiedRatio: 'Abnormal unverified ratio',
  }
  const detectedSignals = materialSignals.sort((a, b) => b.contribution - a.contribution).map(item => {
    const name = friendlyNames[item.key] || item.key
    const evidence = [...ruleEvidence.entries()].find(([ruleName]) => ruleName.includes(name.toLowerCase().split(' ')[0]))?.[1]
    return { name, severity: severityFor(item.score), description: `${name} contributed ${item.contribution} risk point${item.contribution === 1 ? '' : 's'} from a measured score of ${item.score}.`, evidence: evidence || `Measured deterministic feature score: ${item.score}/100.`, contribution: item.contribution }
  })

  return {
    modelPrediction, modelProbability, modelConfidence, riskLevel: severityFor(modelProbability),
    detectedSignals, featureContributions, classifierModelVersion: CLASSIFIER_MODEL_VERSION,
    ruleScore: modelProbability, textRiskScore, behaviourRiskScore, similarityRiskScore, productAnomalyScore,
  }
}
