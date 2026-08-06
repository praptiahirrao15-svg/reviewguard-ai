import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { calculateReviewRisk, DEFAULT_CLASSIFIER_SETTINGS, type ClassifierSettings } from '../_shared/classifier.ts'
import { reviewAlertType } from '../_shared/alert-utils.ts'
import { explanationFailureUpdate } from '../_shared/analysis-state.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { parseExplanation, type GroqExplanation } from '../_shared/explanation-schema.ts'
import { extractReviewFeatures, type HistoricalReview } from '../_shared/feature-extractor.ts'
import { deliverAlertWithoutBlocking } from '../_shared/non-blocking-alert.ts'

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
  products: { id: string; name: string; brand: string; description: string; trust_score: number; seller_id: string | null }
  profiles: { created_at: string; credibility_score: number; account_status: string }
}

function history(rows: Array<Record<string, unknown>> | null): HistoricalReview[] {
  return (rows || []).map(row => ({
    reviewText: String(row.review_text || ''), rating: Number(row.rating || 0),
    isVerifiedPurchase: Boolean(row.is_verified_purchase), createdAt: String(row.created_at),
    productId: row.product_id ? String(row.product_id) : undefined,
    userId: row.user_id ? String(row.user_id) : undefined,
  }))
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
      .select('id,product_id,user_id,title,review_text,rating,is_verified_purchase,created_at,final_label,products(id,name,brand,description,trust_score,seller_id),profiles!reviews_user_id_fkey(created_at,credibility_score,account_status)')
      .eq('id', reviewId).single()
    if (reviewError || !reviewData) return json({ error: 'Review not found' }, 404)
    const review = reviewData as unknown as ReviewRow
    const { data: requesterProfile } = await admin.from('profiles').select('role,account_status').eq('id', user.id).single()
    if (review.user_id !== user.id && requesterProfile?.role !== 'admin') return json({ error: 'Forbidden' }, 403)
    if (review.user_id === user.id && ['suspended', 'disabled'].includes(requesterProfile?.account_status || '')) return json({ error: 'Account is not permitted to request analysis' }, 403)
    const { error: limitError } = await admin.rpc('consume_analysis_rate_limit', { target_user_id: user.id })
    if (limitError) return json({ error: limitError.message.includes('rate limit') ? 'Analysis rate limit reached. Try again after the current hour.' : 'Unable to validate request rate.' }, 429)
    await admin.from('reviews').update({ analysis_status: 'processing', analysis_error: null, explanation_status: 'processing' }).eq('id', reviewId)

    const [reviewerResult, productResult, settingsResult] = await Promise.all([
      admin.from('reviews').select('review_text,rating,is_verified_purchase,created_at,product_id').eq('user_id', review.user_id).neq('id', review.id).order('created_at', { ascending: false }).limit(100),
      admin.from('reviews').select('review_text,rating,is_verified_purchase,created_at,user_id').eq('product_id', review.product_id).neq('id', review.id).order('created_at', { ascending: false }).limit(200),
      admin.from('classification_settings').select('*').limit(1).single(),
    ])
    if (reviewerResult.error || productResult.error || settingsResult.error) throw new Error('Analysis context could not be loaded')
    const features = extractReviewFeatures({
      review: { text: review.review_text, title: review.title, rating: review.rating, isVerifiedPurchase: review.is_verified_purchase, createdAt: review.created_at },
      product: { id: review.products.id, name: review.products.name, brand: review.products.brand, description: review.products.description },
      reviewer: { createdAt: review.profiles.created_at, credibilityScore: Number(review.profiles.credibility_score ?? 50) },
      reviewerHistory: history(reviewerResult.data), productHistory: history(productResult.data),
    })
    const settingRow = settingsResult.data
    const settings: ClassifierSettings = {
      genuineMaxProbability: Number(settingRow.genuine_max_probability),
      suspiciousMaxProbability: Number(settingRow.suspicious_max_probability),
      likelyFakeMinProbability: Number(settingRow.likely_fake_min_probability),
      ruleWeights: settingRow.rule_weights || DEFAULT_CLASSIFIER_SETTINGS.ruleWeights,
    }
    const classification = calculateReviewRisk(features, settings)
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
      extracted_features: { ...features.extractedFeatures, featureContributions: classification.featureContributions }, updated_at: nowIso(),
    }, { onConflict: 'review_id' })
    if (featureError) throw featureError
    const predictionTime = nowIso()
    const { error: predictionError } = await admin.from('reviews').update({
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
    }).eq('id', reviewId)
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

    const { error: credibilityError } = await admin.rpc('recalculate_reviewer_credibility', { target_user_id: review.user_id })
    if (credibilityError) throw credibilityError
    const { data: trust, error: trustError } = await admin.rpc('recalculate_product_trust', { target_product_id: review.product_id })
    if (trustError) throw trustError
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
    return json({ reviewId, classification, explanationStatus, trustScore: score })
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
