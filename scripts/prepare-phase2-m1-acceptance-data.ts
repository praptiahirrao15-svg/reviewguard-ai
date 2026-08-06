import { createClient } from '@supabase/supabase-js'

function required(name: string) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing required environment variable: ${name}`)
  return value
}

const url = required('SUPABASE_URL')
const anonKey = required('SUPABASE_ANON_KEY')
const serviceKey = required('SUPABASE_SERVICE_ROLE_KEY')
const adminEmail = required('TEST_ADMIN_EMAIL').toLowerCase()
const adminPassword = required('TEST_ADMIN_PASSWORD')
const customerEmail = required('TEST_CUSTOMER_EMAIL').toLowerCase()
const customerPassword = required('TEST_CUSTOMER_PASSWORD')
const sellerEmail = required('TEST_SELLER_EMAIL').toLowerCase()
const sellerPassword = required('TEST_SELLER_PASSWORD')

const ids = {
  uniqueProduct: '72000000-0000-4000-8000-000000000001', exactSourceProduct: '72000000-0000-4000-8000-000000000002',
  exactTargetProduct: '72000000-0000-4000-8000-000000000003', nearProduct: '72000000-0000-4000-8000-000000000004',
  templatedProduct: '72000000-0000-4000-8000-000000000005', activityProductOne: '72000000-0000-4000-8000-000000000006',
  activityProductTwo: '72000000-0000-4000-8000-000000000007', activityProductTarget: '72000000-0000-4000-8000-000000000008',
  productAnomaly: '72000000-0000-4000-8000-000000000009', otherSellerProduct: '72000000-0000-4000-8000-000000000010',
  uniqueReview: '74000000-0000-4000-8000-000000000001', exactSourceReview: '74000000-0000-4000-8000-000000000002',
  exactTargetReview: '74000000-0000-4000-8000-000000000003', nearSourceReview: '74000000-0000-4000-8000-000000000004',
  nearTargetReview: '74000000-0000-4000-8000-000000000005', templatedSourceReview: '74000000-0000-4000-8000-000000000006',
  templatedTargetReview: '74000000-0000-4000-8000-000000000007', activityReviewOne: '74000000-0000-4000-8000-000000000008',
  activityReviewTwo: '74000000-0000-4000-8000-000000000009', activityReviewTarget: '74000000-0000-4000-8000-000000000010',
  productAnomalyCustomerReview: '74000000-0000-4000-8000-000000000011', productAnomalySellerReview: '74000000-0000-4000-8000-000000000012',
  productAnomalyAdminReview: '74000000-0000-4000-8000-000000000013', uniquePurchase: '75000000-0000-4000-8000-000000000001',
} as const

type ScenarioName = 'unique' | 'exact' | 'near_duplicate' | 'templated' | 'reviewer_anomaly' | 'product_anomaly'
type PreparedReview = { id: string; product_id: string; user_id: string; rating: number; title: string; review_text: string; created_at: string }

const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
const adminClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
const customerClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
const sellerClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })

async function checked<T>(label: string, promise: PromiseLike<{ data: T; error: unknown }>) {
  const result = await promise
  if (result.error) throw new Error(`${label} failed.`)
  return result.data
}

async function profile(email: string) {
  return checked('Test profile lookup', service.from('profiles').select('id,role,account_status').eq('email', email).single())
}

async function analyze(reviewId: string, client: typeof adminClient) {
  const { data, error } = await client.functions.invoke('analyze-review', { body: { reviewId } })
  if (error) throw new Error(`Analysis failed for ${reviewId}.`)
  if (data?.classification?.classifierModelVersion !== 'reviewguard-rules-v1.1.0') throw new Error(`Unexpected classifier version for ${reviewId}.`)
  console.log(`Analysis completed: ${reviewId}; label=${data.classification.modelPrediction}; probability=${data.classification.modelProbability}; warnings=${data.warnings?.length || 0}`)
}

function iso(minutesAgo: number) {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString()
}

async function main() {
  console.log(`Supabase project confirmed: ${new URL(url).hostname.split('.')[0]}`)
  const [customer, seller, administrator] = await Promise.all([profile(customerEmail), profile(sellerEmail), profile(adminEmail)])
  if (customer.role !== 'customer' || seller.role !== 'seller' || administrator.role !== 'admin') throw new Error('Test account roles are invalid.')
  if ([customer, seller, administrator].some(item => item.account_status !== 'active')) throw new Error('All three test accounts must be active.')
  console.log('Active test customer, seller, and administrator confirmed.')

  const otherSeller = await checked('Other seller lookup', service.from('profiles').select('id').eq('role', 'seller').eq('account_status', 'active').neq('id', seller.id).limit(1).single())
  const category = await checked('Category lookup', service.from('categories').select('id').order('created_at').limit(1).single())
  const productBase = { category_id: category.id, category: 'Phase 2 Acceptance', seller_id: seller.id, seller_display_name: 'Phase Two Acceptance Seller', brand: 'ReviewGuard M1', image_url: 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80', is_active: true, price: 79 }
  const productSpecs = [
    [ids.uniqueProduct, 'phase2-m1-unique-product', 'M1 Unique Review Product'], [ids.exactSourceProduct, 'phase2-m1-exact-source', 'M1 Exact Source Product'],
    [ids.exactTargetProduct, 'phase2-m1-exact-target', 'M1 Exact Target Product'], [ids.nearProduct, 'phase2-m1-near-product', 'M1 Near Duplicate Product'],
    [ids.templatedProduct, 'phase2-m1-template-product', 'M1 Templated Review Product'], [ids.activityProductOne, 'phase2-m1-activity-one', 'M1 Activity Product One'],
    [ids.activityProductTwo, 'phase2-m1-activity-two', 'M1 Activity Product Two'], [ids.activityProductTarget, 'phase2-m1-activity-target', 'M1 Reviewer Anomaly Product'],
    [ids.productAnomaly, 'phase2-m1-product-anomaly', 'M1 Product Anomaly Product'], [ids.otherSellerProduct, 'phase2-m1-other-seller', 'M1 Other Seller Security Product'],
  ]
  const products = productSpecs.map(([id, slug, name]) => ({ ...productBase, id, slug, name, description: `Isolated ${name} used only for repeatable Phase 2 Milestone 1 browser acceptance.` }))
  for (const index of [2, 9]) {
    products[index].seller_id = otherSeller.id
    products[index].seller_display_name = 'Independent Acceptance Seller'
  }
  await checked('Acceptance product upsert', service.from('products').upsert(products, { onConflict: 'id' }))
  console.log(`Acceptance products prepared: ${products.length}`)

  await checked('Unique purchase upsert', service.from('purchases').upsert({ id: ids.uniquePurchase, user_id: customer.id, product_id: ids.uniqueProduct, order_reference: 'PHASE2-M1-UNIQUE-PURCHASE', purchase_date: iso(10_080), status: 'completed' }, { onConflict: 'id' }))
  console.log(`Completed purchase prepared: ${ids.uniquePurchase}`)

  const exactText = 'The Atlas field recorder captured clear dialogue for six interviews, ran for eleven hours, and its metal controls remained responsive throughout light rain.'
  const nearSource = 'The Northstar commuter speaker delivered clear dialogue for six train rides, held charge for eleven hours, and its rubber controls remained responsive in light rain.'
  const nearTarget = 'The Northstar commuter speaker delivered clear dialogue for six train rides, held charge for ten hours, and its rubber controls remained responsive in light rain!'
  const templateSource = 'This premium travel companion offers reliable daily performance, comfortable controls, strong battery life, and excellent value for busy commuters.'
  const templateTarget = 'This premium home companion offers reliable everyday performance, comfortable controls, strong battery life, and excellent value for busy families.'
  const old = iso(4_320)
  const initialReviews: PreparedReview[] = [
    { id: ids.uniqueReview, product_id: ids.uniqueProduct, user_id: customer.id, rating: 4, title: 'Measured performance on overnight rail trips', review_text: 'Across four overnight rail trips, the insulated bottle kept 750 millilitres of water cold for thirteen hours. The lid seal stayed dry in a packed canvas bag, and the textured grip remained secure with wet hands.', created_at: old },
    { id: ids.exactSourceReview, product_id: ids.otherSellerProduct, user_id: administrator.id, rating: 4, title: 'Field recording test', review_text: exactText, created_at: old },
    { id: ids.exactTargetReview, product_id: ids.exactTargetProduct, user_id: customer.id, rating: 4, title: 'Copied field recording report', review_text: exactText, created_at: old },
    { id: ids.nearSourceReview, product_id: ids.nearProduct, user_id: seller.id, rating: 4, title: 'Speaker commute baseline', review_text: nearSource, created_at: old },
    { id: ids.nearTargetReview, product_id: ids.nearProduct, user_id: customer.id, rating: 4, title: 'Speaker commute variation', review_text: nearTarget, created_at: old },
    { id: ids.templatedSourceReview, product_id: ids.templatedProduct, user_id: seller.id, rating: 5, title: 'Travel template baseline', review_text: templateSource, created_at: old },
    { id: ids.templatedTargetReview, product_id: ids.templatedProduct, user_id: administrator.id, rating: 5, title: 'Home template variation', review_text: templateTarget, created_at: old },
    { id: ids.activityReviewOne, product_id: ids.activityProductOne, user_id: customer.id, rating: 5, title: 'Rapid activity record one', review_text: 'The compact lamp switched on quickly, reached full brightness, and used a simple button during this short acceptance check.', created_at: old },
    { id: ids.activityReviewTwo, product_id: ids.activityProductTwo, user_id: customer.id, rating: 5, title: 'Rapid activity record two', review_text: 'The portable charger reached the expected indicator level and powered a phone during this controlled acceptance check.', created_at: old },
    { id: ids.activityReviewTarget, product_id: ids.activityProductTarget, user_id: customer.id, rating: 5, title: 'Rapid reviewer activity target', review_text: 'The travel adapter powered three accessories, remained cool, and fit securely during this controlled acceptance check.', created_at: old },
    { id: ids.productAnomalyCustomerReview, product_id: ids.productAnomaly, user_id: customer.id, rating: 5, title: 'Concentrated rating pattern one', review_text: 'This premium desk companion offers reliable daily performance, comfortable controls, strong battery life, and excellent value for busy offices.', created_at: old },
    { id: ids.productAnomalySellerReview, product_id: ids.productAnomaly, user_id: seller.id, rating: 5, title: 'Concentrated rating pattern two', review_text: 'This premium office companion offers reliable daily performance, comfortable controls, strong battery life, and excellent value for busy teams.', created_at: old },
    { id: ids.productAnomalyAdminReview, product_id: ids.productAnomaly, user_id: administrator.id, rating: 5, title: 'Product anomaly target', review_text: 'This premium work companion offers reliable daily performance, comfortable controls, strong battery life, and excellent value for busy studios.', created_at: old },
  ]
  await checked('Acceptance review upsert', service.from('reviews').upsert(initialReviews.map(review => ({ ...review, is_verified_purchase: review.id === ids.uniqueReview, moderation_status: 'pending' })), { onConflict: 'id' }))
  await checked('Old evidence cleanup', service.from('review_similarity_matches').delete().or(initialReviews.map(review => `source_review_id.eq.${review.id},matched_review_id.eq.${review.id}`).join(',')))
  await checked('Old snapshots cleanup', service.from('review_anomaly_snapshots').delete().in('review_id', initialReviews.map(review => review.id)))
  await checked('Rate-limit reset', service.from('review_rate_limits').upsert([customer.id, seller.id, administrator.id].map(user_id => ({ user_id, window_started_at: new Date().toISOString(), submission_count: 0, analysis_count: 0, updated_at: new Date().toISOString() })), { onConflict: 'user_id' }))
  console.log(`Acceptance reviews prepared: ${initialReviews.length}`)

  const loginResults = await Promise.all([
    customerClient.auth.signInWithPassword({ email: customerEmail, password: customerPassword }),
    sellerClient.auth.signInWithPassword({ email: sellerEmail, password: sellerPassword }),
    adminClient.auth.signInWithPassword({ email: adminEmail, password: adminPassword }),
  ])
  if (loginResults.some(result => result.error)) throw new Error('A test-account login failed.')
  const clientFor = (userId: string) => userId === customer.id ? customerClient : userId === seller.id ? sellerClient : adminClient
  await analyze(ids.uniqueReview, customerClient)

  const recentIds = [ids.activityReviewOne, ids.activityReviewTwo, ids.activityReviewTarget, ids.productAnomalyCustomerReview, ids.productAnomalySellerReview, ids.productAnomalyAdminReview]
  for (const [index, reviewId] of recentIds.entries()) await checked('Acceptance timestamp update', service.from('reviews').update({ created_at: iso(25 - index * 3) }).eq('id', reviewId))
  for (const review of initialReviews.filter(item => item.id !== ids.uniqueReview)) await analyze(review.id, clientFor(review.user_id))

  const scenarioIds: Record<ScenarioName, string> = { unique: ids.uniqueReview, exact: ids.exactTargetReview, near_duplicate: ids.nearTargetReview, templated: ids.templatedTargetReview, reviewer_anomaly: ids.activityReviewTarget, product_anomaly: ids.productAnomalyAdminReview }
  const reviewRows = await checked('Review verification', service.from('reviews').select('id,product_id,model_prediction,model_probability,model_confidence,product_anomaly_score,classifier_model_version,normalized_review_text,review_text_hash,similarity_checked_at,analysis_status,explanation_status,groq_explanation').in('id', Object.values(scenarioIds)))
  const snapshots = await checked('Snapshot verification', service.from('review_anomaly_snapshots').select('*').in('review_id', Object.values(scenarioIds)))
  const matches = await checked('Similarity verification', service.from('review_similarity_matches').select('source_review_id,matched_review_id,similarity_score,match_type,matching_evidence').or(Object.values(scenarioIds).map(id => `source_review_id.eq.${id},matched_review_id.eq.${id}`).join(',')).order('similarity_score', { ascending: false }))
  const settings = await checked('Settings verification', service.from('classification_settings').select('similarity_candidate_limit').limit(1).single())
  const reviewById = new Map(reviewRows.map(review => [review.id, review]))
  const snapshotById = new Map(snapshots.map(snapshot => [snapshot.review_id, snapshot]))
  const matchesFor = (id: string) => matches.filter(match => match.source_review_id === id || match.matched_review_id === id)
  for (const [scenario, reviewId] of Object.entries(scenarioIds)) {
    const review = reviewById.get(reviewId)
    if (!review || !review.normalized_review_text || review.review_text_hash?.length !== 64 || !review.similarity_checked_at || !snapshotById.has(reviewId)) throw new Error(`${scenario} storage verification failed.`)
    if (review.classifier_model_version !== 'reviewguard-rules-v1.1.0' || review.analysis_status !== 'completed' || review.model_probability == null || !review.model_prediction) throw new Error(`${scenario} analysis verification failed.`)
  }
  if (matchesFor(ids.uniqueReview).length) throw new Error('Unique review unexpectedly has suspicious matches.')
  const expected = [
    [ids.exactTargetReview, 100, 100, ['exact', 'cross_product_duplicate']],
    [ids.nearTargetReview, 85, 99.99, ['near_duplicate']],
    [ids.templatedTargetReview, 70, 84.99, ['templated']],
  ] as const
  for (const [reviewId, minimum, maximum, types] of expected) {
    const best = matchesFor(reviewId).sort((left, right) => right.similarity_score - left.similarity_score)[0]
    if (!best || best.similarity_score < minimum || best.similarity_score > maximum || !types.includes(best.match_type as never)) throw new Error(`Similarity expectation failed for ${reviewId}.`)
  }

  const rows = Object.entries(scenarioIds).map(([scenario, reviewId]) => {
    const review = reviewById.get(reviewId)!
    const snapshot = snapshotById.get(reviewId)!
    const best = matchesFor(reviewId).sort((left, right) => right.similarity_score - left.similarity_score)[0]
    return { scenario, reviewId, productId: review.product_id, prediction: review.model_prediction, probability: review.model_probability,
      maximumSimilarity: snapshot.maximum_similarity_score, matchType: best?.match_type || 'none', reviewerAnomaly: snapshot.anomaly_score,
      productAnomaly: review.product_anomaly_score, analysisStatus: review.analysis_status, explanationStatus: review.explanation_status }
  })
  console.table(rows)
  for (const scenario of ['exact', 'near_duplicate', 'templated'] as const) {
    const reviewId = scenarioIds[scenario]
    const match = matchesFor(reviewId).sort((left, right) => right.similarity_score - left.similarity_score)[0]
    console.log(JSON.stringify({ scenario, sourceReviewId: match.source_review_id, matchedReviewId: match.matched_review_id,
      similarity: match.similarity_score, matchType: match.match_type, sameProduct: match.matching_evidence.sameProduct,
      sameReviewer: match.matching_evidence.sameReviewer, sharedPhraseCount: match.matching_evidence.matchingPhraseCount,
      evidence: match.matching_evidence, candidateLimit: settings.similarity_candidate_limit }))
  }
  console.log(JSON.stringify({ routes: { uniqueReview: ids.uniqueReview, exactReview: ids.exactTargetReview, nearReview: ids.nearTargetReview,
    templatedReview: ids.templatedTargetReview, reviewerAnomalyReview: ids.activityReviewTarget,
    productAnomalyReview: ids.productAnomalyAdminReview, anomalousProduct: ids.productAnomaly, otherSellerProduct: ids.otherSellerProduct } }))
  console.log('Phase 2 Milestone 1 acceptance data preparation completed.')
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Acceptance data preparation failed.')
  process.exitCode = 1
})
