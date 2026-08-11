import bundledMlArtifact from '../_shared/models/reviewguard-ott-text-features-logreg-v1.json' with { type: 'json' }
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { reviewAlertType } from '../_shared/alert-utils.ts'
import { explanationFailureUpdate } from '../_shared/analysis-state.ts'
import { calculateAnomalySnapshot, type AnomalyHistoryItem } from '../_shared/anomaly.ts'
import { calculateReviewRisk, DEFAULT_CLASSIFIER_SETTINGS, type ClassifierSettings } from '../_shared/classifier.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { parseExplanation, type GroqExplanation } from '../_shared/explanation-schema.ts'
import { extractReviewFeatures, type HistoricalReview } from '../_shared/feature-extractor.ts'
import { buildMlPersistencePayload, buildReviewPersistenceUpdate, inferMlClassification, parseMlArtifactJson } from '../_shared/ml-inference.ts'
import { deliverAlertWithoutBlocking } from '../_shared/non-blocking-alert.ts'
import { buildSimilarityMatches, hashNormalizedReview, normalizeReviewText, SIMILARITY_MODEL_VERSION, type SimilarityCandidate } from '../_shared/similarity.ts'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const nowIso = () => new Date().toISOString()
const safeError = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'
  ? 'Explanation request timed out.' : 'Plain-language explanation is temporarily unavailable.'

interface ReviewRow {
  id: string; product_id: string; user_id: string; title: string; review_text: string; rating: number
  is_verified_purchase: boolean; created_at: string; final_label: string | null
  normalized_review_text: string | null; review_text_hash: string | null
  products: { id: string; name: string; brand: string; category: string | null; description: string; trust_score: number; seller_id: string | null }
  profiles: { created_at: string; credibility_score: number; account_status: string }
}

interface HistoryRow extends Record<string, unknown> {
  products?: { category?: string | null }
  profiles?: { created_at?: string }
}

function history(rows: Array<Record<string, unknown>> | null): HistoricalReview[] {
  return (rows || []).map(row => ({
    reviewText: String(row.review_text || ''), rating: Number(row.rating || 0),
    isVerifiedPurchase: Boolean(row.is_verified_purchase), createdAt: String(row.created_at),
    productId: row.product_id ? String(row.product_id) : undefined,
    userId: row.user_id ? String(row.user_id) : undefined,
  }))
}

function anomalyHistory(rows: HistoryRow[] | null, now: string): AnomalyHistoryItem[] {
  return (rows || []).map(row => ({
    rating: Number(row.rating || 0), isVerifiedPurchase: Boolean(row.is_verified_purchase), createdAt: String(row.created_at),
    productId: row.product_id ? String(row.product_id) : undefined, category: row.products?.category,
    modelPrediction: row.model_prediction ? String(row.model_prediction) : null, finalLabel: row.final_label ? String(row.final_label) : null,
    reviewerAccountAgeDays: row.profiles?.created_at ? Math.max(0, (new Date(now).getTime() - new Date(row.profiles.created_at).getTime()) / 86_400_000) : undefined,
  }))
}

function buildIndependentMlFeatureMap(review: ReviewRow, features: ReturnType<typeof extractReviewFeatures>, anomaly: AnomalyHistoryItem[] | Record<string, unknown> | null, reviewMeta: { reviewId: string; rating: number; isVerifiedPurchase: boolean }) {
  const anomalySnapshot = anomaly && typeof anomaly === 'object' ? anomaly : null
  return {
    rating: reviewMeta.rating,
    isVerifiedPurchase: reviewMeta.isVerifiedPurchase,
    review_length_score: features.reviewLengthScore,
    repetition_score: features.repetitionScore,
    promotional_language_score: features.promotionalLanguageScore,
    capitalization_score: features.capitalizationScore,
    punctuation_score: features.punctuationScore,
    spam_link_score: features.spamLinkScore,
    rating_sentiment_mismatch_score: features.ratingSentimentMismatchScore,
    generic_language_score: features.genericLanguageScore,
    product_relevance_score: features.productRelevanceScore,
    exact_duplicate_score: features.exactDuplicateScore,
    near_duplicate_score: features.nearDuplicateScore,
    review_frequency_score: features.reviewFrequencyScore,
    account_age_risk_score: features.accountAgeRiskScore,
    rating_extremity_score: features.ratingExtremityScore,
    unverified_purchase_risk_score: features.unverifiedPurchaseRiskScore,
    product_review_burst_score: features.productReviewBurstScore,
    reviewer_credibility_score: features.reviewerCredibilityScore,
    poor_text_quality_score: features.poorTextQualityScore,
    cross_product_duplicate_score: features.crossProductDuplicateScore,
    rating_manipulation_score: features.ratingManipulationScore,
    abnormal_verified_ratio_score: features.abnormalVerifiedRatioScore,
    reviewer_reviews_last_hour: Number((anomalySnapshot as Record<string, unknown> | null)?.reviewerReviewsLastHour ?? 0),
    reviewer_reviews_last_day: Number((anomalySnapshot as Record<string, unknown> | null)?.reviewerReviewsLastDay ?? 0),
    product_reviews_last_hour: Number((anomalySnapshot as Record<string, unknown> | null)?.productReviewsLastHour ?? 0),
    product_reviews_last_day: Number((anomalySnapshot as Record<string, unknown> | null)?.productReviewsLastDay ?? 0),
    product_recent_five_star_ratio: Number((anomalySnapshot as Record<string, unknown> | null)?.productRecentFiveStarRatio ?? 0),
    product_recent_one_star_ratio: Number((anomalySnapshot as Record<string, unknown> | null)?.productRecentOneStarRatio ?? 0),
    product_verified_ratio: Number((anomalySnapshot as Record<string, unknown> | null)?.productVerifiedRatio ?? 0),
    product_rating_shift: Number((anomalySnapshot as Record<string, unknown> | null)?.productRatingShift ?? 0),
    maximum_similarity_score: Number((anomalySnapshot as Record<string, unknown> | null)?.maximumSimilarityScore ?? 0),
    anomaly_score: Number((anomalySnapshot as Record<string, unknown> | null)?.anomalyScore ?? 0),
  }
}

async function readIndependentMlArtifact() {
  const inlineArtifact = Deno.env.get('REVIEWGUARD_ML_ARTIFACT')
  if (inlineArtifact) return parseMlArtifactJson(inlineArtifact)

  const artifactPath = Deno.env.get('REVIEWGUARD_ML_ARTIFACT_PATH')
  if (artifactPath) {
    try {
      const contents = await Deno.readTextFile(artifactPath)
      const parsedArtifact = parseMlArtifactJson(contents)
      if (parsedArtifact) return parsedArtifact
    } catch {
      // Fall back to the bundled, versioned model below.
    }
  }

  return parseMlArtifactJson(JSON.stringify(bundledMlArtifact))
}
async function requestGroqExplanation(review: ReviewRow, classification: ReturnType<typeof calculateReviewRisk>, extractedFeatures: Record<string, unknown>) {
  const apiKey = Deno.env.get('GROQ_API_KEY')
  if (!apiKey) throw new Error('Explanation provider is not configured')
  const prompt = `You explain an already-computed deterministic review-risk assessment.
The fixed prediction, probability, and confidence below are authoritative. Never change, dispute,
or return them. Do not classify the review. Use cautious, plain language and never claim proof of fraud.
Return ONLY strict JSON with exactly these keys:
explanationSummary (string), conciseReasons (string array), customerFriendlyExplanation (string),
administratorInvestigationSummary (string), highlightedPhrases (array of objects with phrase, reason,
risk where risk is low|medium|high), limitations (string).

Fixed deterministic assessment: ${JSON.stringify({
    prediction: classification.modelPrediction, probability: classification.modelProbability,
    confidence: classification.modelConfidence, riskLevel: classification.riskLevel,
    signals: classification.detectedSignals, product: { name: review.products.name, brand: review.products.brand },
    reviewerBehaviour: {
      reviewsLastHour: extractedFeatures.reviewerReviewsLastHour,
      reviewsLastDay: extractedFeatures.reviewerReviewsLastDay,
      accountAgeDays: extractedFeatures.accountAgeDays,
      reviewerUnverifiedRatio: extractedFeatures.reviewerUnverifiedRatio,
    },
    productAnomalies: {
      reviewsLastHour: extractedFeatures.productReviewsLastHour,
      reviewsLastDay: extractedFeatures.productReviewsLastDay,
      recentExtremeRatingRatio: extractedFeatures.recentExtremeRatingRatio,
      maximumTextSimilarity: extractedFeatures.maximumSimilarity,
    },
  })}
Product review text (for explanation and exact short phrase highlighting only): ${JSON.stringify(review.review_text)}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST', signal: controller.signal,
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: Deno.env.get('GROQ_MODEL') || 'llama-3.3-70b-versatile', temperature: 0.1,
        response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }],
      }),
    })
    if (!response.ok) throw new Error('Explanation provider unavailable')
    const payload = await response.json()
    const raw = payload?.choices?.[0]?.message?.content
    if (typeof raw !== 'string') throw new Error('Explanation response missing')
    let candidate: unknown
    try { candidate = JSON.parse(raw) } catch { throw new Error('Explanation returned invalid JSON') }
    const parsed = parseExplanation(candidate)
    if (!parsed.success) throw new Error('Explanation response failed validation')
    return parsed.data
  } finally { clearTimeout(timer) }
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  let activeReviewId: string | null = null
  let deterministicSaved = false
  try {
    const authorization = request.headers.get('Authorization')
    if (!authorization) return json({ error: 'Authentication required' }, 401)
    const url = Deno.env.get('SUPABASE_URL')!
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } } })
    const admin = createClient(url, serviceRoleKey)
    const { data: { user } } = await client.auth.getUser()
    if (!user) return json({ error: 'Invalid session' }, 401)
    const body = await request.json().catch(() => null)
    const reviewId = body?.reviewId
    if (typeof reviewId !== 'string' || !uuid.test(reviewId)) return json({ error: 'Invalid review ID' }, 400)
    activeReviewId = reviewId

    const { data: reviewData, error: reviewError } = await admin.from('reviews')
      .select('id,product_id,user_id,title,review_text,normalized_review_text,review_text_hash,rating,is_verified_purchase,created_at,final_label,products(id,name,brand,category,description,trust_score,seller_id),profiles!reviews_user_id_fkey(created_at,credibility_score,account_status)')
      .eq('id', reviewId).single()
    if (reviewError || !reviewData) return json({ error: 'Review not found' }, 404)
    const review = reviewData as unknown as ReviewRow
    const { data: requesterProfile } = await admin.from('profiles').select('role,account_status').eq('id', user.id).single()
    if (review.user_id !== user.id && requesterProfile?.role !== 'admin') return json({ error: 'Forbidden' }, 403)
    if (review.user_id === user.id && ['suspended', 'disabled'].includes(requesterProfile?.account_status || '')) return json({ error: 'Account is not permitted to request analysis' }, 403)
    const { error: limitError } = await admin.rpc('consume_analysis_rate_limit', { target_user_id: user.id })
    if (limitError) return json({ error: limitError.message.includes('rate limit') ? 'Analysis rate limit reached. Try again after the current hour.' : 'Unable to validate request rate.' }, 429)
    await admin.from('reviews').update({ analysis_status: 'processing', analysis_error: null, explanation_status: 'processing' }).eq('id', reviewId)

    const normalizedText = normalizeReviewText(review.review_text)
    const reviewTextHash = await hashNormalizedReview(review.review_text)
    const { error: normalizationError } = await admin.from('reviews').update({ normalized_review_text: normalizedText, review_text_hash: reviewTextHash }).eq('id', reviewId)
    if (normalizationError) throw new Error('Review normalization could not be stored')

    const [reviewerResult, productResult, settingsResult, overrideResult] = await Promise.all([
      admin.from('reviews').select('review_text,rating,is_verified_purchase,created_at,product_id,model_prediction,final_label,products(category)').eq('user_id', review.user_id).neq('id', review.id).order('created_at', { ascending: false }).limit(500),
      admin.from('reviews').select('review_text,rating,is_verified_purchase,created_at,user_id,model_prediction,final_label,profiles!reviews_user_id_fkey(created_at)').eq('product_id', review.product_id).neq('id', review.id).order('created_at', { ascending: false }).limit(500),
      admin.from('classification_settings').select('*').limit(1).single(),
      admin.from('admin_decisions').select('id,reviews!inner(user_id)', { count: 'exact', head: true }).eq('reviews.user_id', review.user_id),
    ])
    if (reviewerResult.error || productResult.error || settingsResult.error || overrideResult.error) throw new Error('Analysis context could not be loaded')
    const settingRow = settingsResult.data
    let similarityFailure: string | null = null
    let similarityMatches: ReturnType<typeof buildSimilarityMatches> = []
    const { data: candidateRows, error: candidateError } = await admin.rpc('get_review_similarity_candidates', {
      target_review_id: review.id, candidate_window_days: Number(settingRow.similarity_window_days || 30),
      candidate_limit: Number(settingRow.similarity_candidate_limit || 60),
    })
    if (candidateError) similarityFailure = 'Database-backed similarity candidate retrieval failed.'
    else {
      const candidates: SimilarityCandidate[] = (candidateRows || []).map((row: Record<string, unknown>) => ({
        reviewId: String(row.review_id), productId: String(row.product_id), userId: String(row.user_id),
        normalizedText: String(row.normalized_text || ''), databaseSimilarity: Number(row.similarity_score || 0),
        sameProduct: Boolean(row.same_product), sameReviewer: Boolean(row.same_reviewer),
      }))
      similarityMatches = buildSimilarityMatches({ id: review.id, productId: review.product_id, userId: review.user_id, normalizedText }, candidates, {
        exact: Number(settingRow.exact_similarity_threshold || 100), nearDuplicate: Number(settingRow.near_duplicate_threshold || 85),
        templated: Number(settingRow.templated_similarity_threshold || 70), matchLimit: Number(settingRow.similarity_match_limit || 10),
      })
      const { error: deleteMatchesError } = await admin.from('review_similarity_matches').delete().or(`source_review_id.eq.${review.id},matched_review_id.eq.${review.id}`)
      if (deleteMatchesError) similarityFailure = 'Existing similarity evidence could not be refreshed.'
      else if (similarityMatches.length) {
        const { error: matchError } = await admin.from('review_similarity_matches').upsert(similarityMatches.map(match => ({
          source_review_id: match.sourceReviewId, matched_review_id: match.matchedReviewId,
          similarity_score: match.similarityScore, match_type: match.matchType,
          matching_evidence: match.matchingEvidence, model_version: SIMILARITY_MODEL_VERSION,
        })), { onConflict: 'source_review_id,matched_review_id' })
        if (matchError) similarityFailure = 'Similarity evidence could not be stored.'
      }
    }

    const analysisTime = nowIso()
    const anomaly = calculateAnomalySnapshot({
      now: analysisTime, currentRating: review.rating, currentVerified: review.is_verified_purchase,
      currentProductId: review.product_id, currentCategory: review.products.category,
      reviewerHistory: anomalyHistory(reviewerResult.data as HistoryRow[] | null, analysisTime),
      productHistory: anomalyHistory(productResult.data as HistoryRow[] | null, analysisTime),
      matches: similarityMatches, reviewerCredibility: Number(review.profiles.credibility_score ?? 50),
      administratorOverrideCount: overrideResult.count || 0,
    })
    const { error: anomalyError } = await admin.from('review_anomaly_snapshots').upsert({
      review_id: review.id, reviewer_reviews_last_hour: anomaly.reviewerReviewsLastHour,
      reviewer_reviews_last_day: anomaly.reviewerReviewsLastDay, reviewer_extreme_rating_ratio: anomaly.reviewerExtremeRatingRatio,
      reviewer_unverified_ratio: anomaly.reviewerUnverifiedRatio, reviewer_cross_product_duplicate_count: anomaly.reviewerCrossProductDuplicateCount,
      product_reviews_last_hour: anomaly.productReviewsLastHour, product_reviews_last_day: anomaly.productReviewsLastDay,
      product_recent_five_star_ratio: anomaly.productRecentFiveStarRatio, product_recent_one_star_ratio: anomaly.productRecentOneStarRatio,
      product_verified_ratio: anomaly.productVerifiedRatio, product_rating_shift: anomaly.productRatingShift,
      maximum_similarity_score: anomaly.maximumSimilarityScore, anomaly_score: anomaly.anomalyScore,
      anomaly_signals: { ...anomaly.anomalySignals, similarityStatus: similarityFailure ? 'failed' : 'completed', similarityFailure }, updated_at: analysisTime,
    }, { onConflict: 'review_id' })
    if (anomalyError) throw new Error('Anomaly snapshot could not be stored')

    const features = extractReviewFeatures({
      review: { text: review.review_text, title: review.title, rating: review.rating, isVerifiedPurchase: review.is_verified_purchase, createdAt: review.created_at },
      product: { id: review.products.id, name: review.products.name, brand: review.products.brand, description: review.products.description },
      reviewer: { createdAt: review.profiles.created_at, credibilityScore: Number(review.profiles.credibility_score ?? 50) },
      reviewerHistory: history(reviewerResult.data), productHistory: history(productResult.data),
    })
    features.exactDuplicateScore = similarityMatches.some(match => match.matchType === 'exact') ? 100 : 0
    features.nearDuplicateScore = anomaly.maximumSimilarityScore >= 85 ? anomaly.maximumSimilarityScore : anomaly.maximumSimilarityScore >= 70 ? 55 : 0
    features.crossProductDuplicateScore = Math.min(100, anomaly.reviewerCrossProductDuplicateCount * 65)
    features.reviewFrequencyScore = Math.min(100, Math.max(Math.max(0, anomaly.reviewerReviewsLastHour - 1) * 35, Math.max(0, anomaly.reviewerReviewsLastDay - 4) * 12))
    features.ratingExtremityScore = anomaly.reviewerExtremeRatingRatio >= 90 ? 90 : anomaly.reviewerExtremeRatingRatio >= 75 ? 55 : 0
    features.unverifiedPurchaseRiskScore = review.is_verified_purchase ? 0 : anomaly.reviewerUnverifiedRatio >= 80 ? 80 : 45
    features.productReviewBurstScore = Math.min(100, Math.max(Math.max(0, anomaly.productReviewsLastHour - 3) * 22, Math.max(0, anomaly.productReviewsLastDay - 10) * 7))
    features.ratingManipulationScore = Math.min(100, Math.abs(anomaly.productRatingShift) * 25)
    features.abnormalVerifiedRatioScore = productResult.data.length >= 5 && anomaly.productVerifiedRatio < 20 ? 75 : 0
    features.extractedFeatures = { ...features.extractedFeatures, ...anomaly, maximumSimilarity: anomaly.maximumSimilarityScore,
      similarityStatus: similarityFailure ? 'failed' : 'completed', similarityFailure }
    const settings: ClassifierSettings = {
      genuineMaxProbability: Number(settingRow.genuine_max_probability),
      suspiciousMaxProbability: Number(settingRow.suspicious_max_probability),
      likelyFakeMinProbability: Number(settingRow.likely_fake_min_probability),
      ruleWeights: settingRow.rule_weights || DEFAULT_CLASSIFIER_SETTINGS.ruleWeights,
    }
    const classification = calculateReviewRisk(features, settings)
    const mlArtifact = await readIndependentMlArtifact()
    const mlFeatureValues = buildIndependentMlFeatureMap(review, features, anomaly, {
      reviewId: review.id,
      rating: review.rating,
      isVerifiedPurchase: review.is_verified_purchase,
    })
    const mlInference = mlArtifact ? inferMlClassification(mlArtifact, mlFeatureValues, review.review_text) : null
    const mlPersistencePayload = buildMlPersistencePayload(mlInference)
    const { error: featureError } = await admin.from('review_feature_analysis').upsert({
      review_id: reviewId, review_length_score: features.reviewLengthScore, repetition_score: features.repetitionScore,
      promotional_language_score: features.promotionalLanguageScore, capitalization_score: features.capitalizationScore,
      punctuation_score: features.punctuationScore, spam_link_score: features.spamLinkScore,
      rating_sentiment_mismatch_score: features.ratingSentimentMismatchScore, generic_language_score: features.genericLanguageScore,
      product_relevance_score: features.productRelevanceScore, exact_duplicate_score: features.exactDuplicateScore,
      near_duplicate_score: features.nearDuplicateScore, review_frequency_score: features.reviewFrequencyScore,
      account_age_risk_score: features.accountAgeRiskScore, rating_extremity_score: features.ratingExtremityScore,
      unverified_purchase_risk_score: features.unverifiedPurchaseRiskScore, product_review_burst_score: features.productReviewBurstScore,
      reviewer_credibility_score: features.reviewerCredibilityScore, detected_rules: features.detectedRules,
      extracted_features: {
        ...features.extractedFeatures,
        featureContributions: classification.featureContributions,
        mlFeatureContributions: mlInference?.contributions ?? null,
      }, updated_at: nowIso(),
    }, { onConflict: 'review_id' })
    if (featureError) throw featureError
    const predictionTime = nowIso()
    const persistenceUpdate = buildReviewPersistenceUpdate({
      model_prediction: classification.modelPrediction, model_probability: classification.modelProbability,
      model_confidence: classification.modelConfidence, rule_score: classification.ruleScore,
      text_risk_score: classification.textRiskScore, behaviour_risk_score: classification.behaviourRiskScore,
      similarity_risk_score: classification.similarityRiskScore, product_anomaly_score: classification.productAnomalyScore,
      classifier_model_version: classification.classifierModelVersion, prediction_created_at: predictionTime,
      ai_label: classification.modelPrediction, fake_probability: classification.modelProbability,
      authenticity_score: 100 - classification.modelProbability, confidence_score: classification.modelConfidence,
      sentiment: features.sentiment, detected_signals: classification.detectedSignals,
      highlighted_phrases: [], model_name: classification.classifierModelVersion,
      explanation_status: 'processing', analysis_status: 'processing', analysis_error: null,
      similarity_checked_at: analysisTime,
    }, mlInference)
    const { error: predictionError } = await admin.from('reviews').update(persistenceUpdate).eq('id', reviewId)
    if (predictionError) throw predictionError
    deterministicSaved = true

    let explanation: GroqExplanation | null = null
    let explanationStatus: 'completed' | 'failed' = 'completed'
    try { explanation = await requestGroqExplanation(review, classification, features.extractedFeatures) }
    catch (error) {
      explanationStatus = 'failed'
      await admin.from('reviews').update({ ...explanationFailureUpdate(safeError(error)), analysed_at: nowIso(), analyzed_at: nowIso() }).eq('id', reviewId)
    }
    if (explanation) {
      await admin.from('reviews').update({
        groq_explanation: { ...explanation, providerModel: Deno.env.get('GROQ_MODEL') || 'llama-3.3-70b-versatile' },
        explanation_summary: explanation.explanationSummary, highlighted_phrases: explanation.highlightedPhrases,
        explanation_status: 'completed', analysis_status: 'completed', analysis_error: null,
        analysed_at: nowIso(), analyzed_at: nowIso(),
      }).eq('id', reviewId)
    }

    const postAnalysisWarnings: string[] = []
    if (similarityFailure) postAnalysisWarnings.push(similarityFailure)
    const { error: credibilityError } = await admin.rpc('recalculate_reviewer_credibility', { target_user_id: review.user_id })
    if (credibilityError) postAnalysisWarnings.push('Reviewer credibility recalculation failed.')
    const { data: trust, error: trustError } = await admin.rpc('recalculate_product_trust', { target_product_id: review.product_id })
    if (trustError) postAnalysisWarnings.push('Product trust-score recalculation failed.')
    const score = Number(trust?.score ?? review.products.trust_score)
    const since = new Date(Date.now() - 3_600_000).toISOString()
    const { count: recentRiskCount } = await admin.from('reviews').select('id', { count: 'exact', head: true })
      .eq('product_id', review.product_id).gte('created_at', since).in('model_prediction', ['suspicious', 'likely_fake'])
    const alertType = reviewAlertType({ modelProbability: classification.modelProbability, finalLabel: review.final_label, trustScore: score, recentRiskCount: recentRiskCount ?? 0 })
    if (alertType) {
      const internalSecret = Deno.env.get('ALERT_INTERNAL_SECRET')
      const alertPromise = deliverAlertWithoutBlocking(async () => {
        if (!internalSecret) throw new Error('Internal alert secret is not configured')
        const response = await fetch(`${url}/functions/v1/send-review-alert`, {
          method: 'POST', headers: {
            apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`,
            'x-reviewguard-internal': internalSecret, 'Content-Type': 'application/json',
          }, body: JSON.stringify({ reviewId, alertType }),
        })
        if (!response.ok) throw new Error('Alert function rejected the request')
      })
      EdgeRuntime.waitUntil(alertPromise)
    }
    return json({ reviewId, classification, explanationStatus, trustScore: score, warnings: postAnalysisWarnings })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to analyse review'
    if (activeReviewId) {
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
      await admin.from('reviews').update({
        analysis_status: deterministicSaved ? 'completed' : 'failed',
        explanation_status: deterministicSaved ? 'failed' : 'not_started',
        analysis_error: deterministicSaved ? null : message.slice(0, 300),
      }).eq('id', activeReviewId)
    }
    return json({ error: deterministicSaved ? 'Prediction saved, but post-analysis processing failed.' : message }, 500)
  }
})

