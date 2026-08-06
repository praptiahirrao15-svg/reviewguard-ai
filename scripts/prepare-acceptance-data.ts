import { createClient } from '@supabase/supabase-js'

function required(name: string) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing required environment variable: ${name}`)
  return value
}

const url = required('SUPABASE_URL')
const anonKey = required('SUPABASE_ANON_KEY')
const serviceKey = required('SUPABASE_SERVICE_ROLE_KEY')
const customerEmail = required('TEST_CUSTOMER_EMAIL').toLowerCase()
const customerPassword = required('TEST_CUSTOMER_PASSWORD')
const sellerEmail = required('TEST_SELLER_EMAIL').toLowerCase()
const adminEmail = required('TEST_ADMIN_EMAIL').toLowerCase()
const adminPassword = required('TEST_ADMIN_PASSWORD')

const ids = {
  assignedProduct: '61000000-0000-4000-8000-000000000001',
  similarityProduct: '61000000-0000-4000-8000-000000000002',
  similarityProductTwo: '61000000-0000-4000-8000-000000000003',
  similarityProductThree: '61000000-0000-4000-8000-000000000004',
  flaggedProduct: '61000000-0000-4000-8000-000000000005',
  assignedPurchase: '62000000-0000-4000-8000-000000000001',
  similarityReview: '63000000-0000-4000-8000-000000000001',
  similarityReviewTwo: '63000000-0000-4000-8000-000000000002',
  similarityReviewThree: '63000000-0000-4000-8000-000000000003',
  flaggedReview: '63000000-0000-4000-8000-000000000004',
}

const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
const projectReference = new URL(url).hostname.split('.')[0]
console.log(`Supabase project confirmed: ${projectReference}`)

async function functionError(label: string, error: unknown) {
  const context = (error as { context?: Response })?.context
  const detail = context ? await context.text() : error instanceof Error ? error.message : String(error)
  throw new Error(`${label} failed: ${detail}`)
}

async function profileId(email: string) {
  const { data, error } = await service.from('profiles').select('id,role,account_status').eq('email', email).single()
  if (error) throw error
  return data as { id: string; role: string; account_status: string }
}

const customer = await profileId(customerEmail)
const seller = await profileId(sellerEmail)
const administrator = await profileId(adminEmail)
if (customer.role !== 'customer' || seller.role !== 'seller' || administrator.role !== 'admin') {
  throw new Error('Test account roles are not ready.')
}
console.log(`Test seller found: ${seller.id}`)

const { data: category, error: categoryError } = await service.from('categories').select('id').order('created_at').limit(1).single()
if (categoryError) throw categoryError

const productBase = {
  category_id: category.id,
  category: 'Acceptance Testing',
  seller_id: seller.id,
  seller_display_name: 'Phase One Test Seller',
  brand: 'ReviewGuard Acceptance',
  image_url: 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80',
  is_active: true,
}
const products = [
  { ...productBase, id: ids.assignedProduct, slug: 'phase1-acceptance-customer-product', name: 'Phase 1 Customer Acceptance Product', description: 'A dedicated active product for the Phase 1 customer browser acceptance review.', price: 49 },
  { ...productBase, id: ids.similarityProduct, slug: 'phase1-acceptance-similarity-product', name: 'Phase 1 Similarity Evidence Product', description: 'A dedicated product used only to create deterministic similarity evidence.', price: 59 },
  { ...productBase, id: ids.similarityProductTwo, slug: 'phase1-acceptance-similarity-product-two', name: 'Phase 1 Similarity Evidence Product Two', description: 'A second isolated product used only to build deterministic review-history evidence.', price: 62 },
  { ...productBase, id: ids.similarityProductThree, slug: 'phase1-acceptance-similarity-product-three', name: 'Phase 1 Similarity Evidence Product Three', description: 'A third isolated product used only to build deterministic review-history evidence.', price: 65 },
  { ...productBase, id: ids.flaggedProduct, slug: 'phase1-acceptance-flagged-product', name: 'Phase 1 Flagged Review Product', description: 'A dedicated product containing the flagged review used during administrator acceptance.', price: 69 },
]
const { error: productsError } = await service.from('products').upsert(products, { onConflict: 'id' })
if (productsError) throw productsError
console.log(`Acceptance product upserted: ${ids.assignedProduct}`)
const { data: verifiedProduct, error: productVerificationError } = await service
  .from('products').select('id,name,is_active,seller_id').eq('id', ids.assignedProduct).single()
if (productVerificationError) throw productVerificationError
if (verifiedProduct.name !== 'Phase 1 Customer Acceptance Product' || !verifiedProduct.is_active || verifiedProduct.seller_id !== seller.id) {
  throw new Error('Acceptance product verification failed.')
}
console.log(`Product verified: ${verifiedProduct.id}`)

const { error: purchaseError } = await service.from('purchases').upsert({
  id: ids.assignedPurchase,
  user_id: customer.id,
  product_id: ids.assignedProduct,
  order_reference: 'PHASE1-ACCEPTANCE-ORDER-001',
  purchase_date: new Date(Date.now() - 7 * 86400000).toISOString(),
  status: 'completed',
}, { onConflict: 'id' })
if (purchaseError) throw purchaseError
console.log(`Purchase prepared: ${ids.assignedPurchase}`)

const { count: assignedReviewCount, error: assignedReviewError } = await service
  .from('reviews').select('id', { count: 'exact', head: true })
  .eq('user_id', customer.id).eq('product_id', ids.assignedProduct)
if (assignedReviewError) throw assignedReviewError
if (assignedReviewCount !== 0) throw new Error('The assigned acceptance product already has a customer review.')

const customerClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
const { error: customerLoginError } = await customerClient.auth.signInWithPassword({ email: customerEmail, password: customerPassword })
if (customerLoginError) throw new Error(`Customer login failed: ${customerLoginError.message}`)

const promotionalText = 'BEST PRODUCT BEST PRODUCT BEST PRODUCT!!! BUY NOW at https://example.invalid/deal MUST BUY BEST EVER PERFECT PRODUCT 100% RECOMMEND BEST PRODUCT BEST PRODUCT!!!'
const reviewInputs = [
  { id: ids.similarityReview, product_id: ids.similarityProduct, rating: 1, title: 'MUST BUY THIS BEST PRODUCT', review_text: promotionalText },
  { id: ids.similarityReviewTwo, product_id: ids.similarityProductTwo, rating: 1, title: 'MUST BUY THIS BEST PRODUCT', review_text: promotionalText },
  { id: ids.similarityReviewThree, product_id: ids.similarityProductThree, rating: 1, title: 'MUST BUY THIS BEST PRODUCT', review_text: promotionalText },
  { id: ids.flaggedReview, product_id: ids.flaggedProduct, rating: 1, title: 'MUST BUY THIS BEST PRODUCT', review_text: promotionalText },
]

for (const input of reviewInputs) {
  const { data: existing, error: lookupError } = await service.from('reviews').select('id,analysis_status').eq('id', input.id).maybeSingle()
  if (lookupError) throw lookupError
  if (!existing) {
    const { error } = await customerClient.from('reviews').insert({ ...input, user_id: customer.id, analysis_status: 'processing' })
    if (error) throw error
  }
  const { data: current, error: currentError } = await service.from('reviews').select('analysis_status').eq('id', input.id).single()
  if (currentError) throw currentError
  if (current.analysis_status !== 'completed') {
    const { error } = await customerClient.functions.invoke('analyze-review', { body: { reviewId: input.id } })
    if (error) await functionError(`Analysis for ${input.id}`, error)
  }
}

const adminClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
const { error: adminLoginError } = await adminClient.auth.signInWithPassword({ email: adminEmail, password: adminPassword })
if (adminLoginError) throw new Error(`Administrator login failed: ${adminLoginError.message}`)

const { count: decisionCount, error: decisionCountError } = await service
  .from('admin_decisions').select('id', { count: 'exact', head: true }).eq('review_id', ids.similarityReview)
if (decisionCountError) throw decisionCountError
if (!decisionCount) {
  const { data: similarity, error: similarityError } = await service.from('reviews').select('model_prediction').eq('id', ids.similarityReview).single()
  if (similarityError) throw similarityError
  const { error } = await adminClient.rpc('record_admin_decision', {
    target_review_id: ids.similarityReview,
    target_decision: similarity.model_prediction,
    decision_override_reason: null,
    decision_notes: 'Phase 1 acceptance control decision.',
    target_used_for_training: true,
    hide_review: false,
  })
  if (error) throw error
}

const { error: flagError } = await adminClient.rpc('moderate_review', {
  target_review_id: ids.flaggedReview,
  target_status: 'flagged',
  moderation_notes: 'Prepared for Phase 1 administrator browser acceptance.',
})
if (flagError) throw flagError
console.log(`Flagged review prepared: ${ids.flaggedReview}`)

await new Promise(resolve => setTimeout(resolve, 2500))
const firstAlert = await adminClient.functions.invoke('send-review-alert', { body: { reviewId: ids.flaggedReview, alertType: 'model_probability_threshold' } })
if (firstAlert.error) await functionError('First mock alert', firstAlert.error)
const duplicateAlert = await adminClient.functions.invoke('send-review-alert', { body: { reviewId: ids.flaggedReview, alertType: 'model_probability_threshold' } })
if (duplicateAlert.error) await functionError('Duplicate mock alert', duplicateAlert.error)

const [reviewResult, featureResult, historyResult, decisionResult, moderationResult, notificationResult, alertResult, settingsResult] = await Promise.all([
  service.from('reviews').select('id,model_prediction,model_probability,model_confidence,classifier_model_version,rule_score,text_risk_score,behaviour_risk_score,similarity_risk_score,product_anomaly_score,detected_signals,groq_explanation,analysis_status,explanation_status,moderation_status,administrator_final_decision,administrator_override_reason').eq('id', ids.flaggedReview).single(),
  service.from('review_feature_analysis').select('id,review_id,created_at').eq('review_id', ids.flaggedReview).single(),
  service.from('trust_score_history').select('id,product_id,verified_purchase_score,genuine_review_score,rating_consistency_component,reviewer_credibility_component,review_quality_component,seller_reliability_component,calculated_at').eq('product_id', ids.flaggedProduct).order('calculated_at', { ascending: false }).limit(1).single(),
  service.from('admin_decisions').select('id,review_id,final_decision,created_at').eq('review_id', ids.similarityReview).limit(1).single(),
  service.from('moderation_logs').select('id,review_id,new_status,created_at').eq('review_id', ids.flaggedReview).order('created_at', { ascending: false }).limit(1).single(),
  service.from('notifications').select('id,type,created_at').in('user_id', [customer.id, seller.id]).order('created_at', { ascending: false }).limit(5),
  service.from('email_alerts').select('id,review_id,delivery_status,resend_message_id,created_at').eq('review_id', ids.flaggedReview).order('created_at', { ascending: false }).limit(5),
  service.from('classification_settings').select('id,genuine_max_probability,suspicious_max_probability,likely_fake_min_probability,updated_at').limit(1).single(),
])
for (const result of [reviewResult, featureResult, historyResult, decisionResult, moderationResult, notificationResult, alertResult, settingsResult]) {
  if (result.error) throw result.error
}

const review = reviewResult.data
console.log(JSON.stringify({
  accounts: {
    customer: { id: customer.id, role: customer.role, status: customer.account_status },
    seller: { id: seller.id, role: seller.role, status: seller.account_status },
    administrator: { id: administrator.id, role: administrator.role, status: administrator.account_status },
  },
  assignedProduct: { id: ids.assignedProduct, active: true, sellerId: seller.id, completedPurchaseId: ids.assignedPurchase, priorCustomerReviews: assignedReviewCount },
  flaggedReview: {
    id: review.id, prediction: review.model_prediction, probability: review.model_probability,
    confidence: review.model_confidence, modelVersion: review.classifier_model_version,
    ruleScore: review.rule_score, textRisk: review.text_risk_score, behaviourRisk: review.behaviour_risk_score,
    similarityRisk: review.similarity_risk_score, productAnomalyRisk: review.product_anomaly_score,
    detectedSignalCount: Array.isArray(review.detected_signals) ? review.detected_signals.length : 0,
    groqExplanationPresent: Boolean(review.groq_explanation), analysisStatus: review.analysis_status,
    explanationStatus: review.explanation_status, moderationStatus: review.moderation_status,
    administratorFinalDecision: review.administrator_final_decision,
    administratorOverrideReasonPresent: Boolean(review.administrator_override_reason),
  },
  featureAnalysis: featureResult.data,
  trustHistory: historyResult.data,
  controlAdminDecision: decisionResult.data,
  moderationLog: moderationResult.data,
  notifications: notificationResult.data,
  alerts: alertResult.data,
  duplicateAlertStatus: duplicateAlert.data?.delivery_status,
  classificationSettings: settingsResult.data,
}, null, 2))
console.log('Acceptance data preparation completed.')
