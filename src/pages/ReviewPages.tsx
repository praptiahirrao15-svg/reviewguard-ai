import { AlertTriangle, ArrowLeft, CheckCircle2, Info, LoaderCircle, RefreshCw, ShieldAlert, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { reviewSchema, type ReviewFormData } from '../validation/review'
import { supabase } from '../lib/supabase'
import { useAuth } from '../features/auth/AuthContext'
import type { Phrase, Product, Review, TrustHistory } from '../types'
import { Badge, ClassificationBadge } from '../components/common/Badge'
import { ScoreRing } from '../components/common/ScoreRing'
import { ReviewCard } from '../components/reviews/ReviewCard'
import { analyzeReview, createReview, getOwnReviews, getReview } from '../services/reviews'
import { getProduct, getTrustHistory } from '../services/products'
import { date } from '../lib/utils'

interface ExplanationView {
  explanationSummary?: string
  conciseReasons?: string[]
  customerFriendlyExplanation?: string
  highlightedPhrases?: Phrase[]
  limitations?: string
}

export function SubmitReviewPage() {
  const { productId } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [product, setProduct] = useState<Product | null>(null)
  const [purchaseId, setPurchaseId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [phase, setPhase] = useState('')
  const [failure, setFailure] = useState('')
  const { register, handleSubmit, formState: { errors, isSubmitting }, watch } = useForm<ReviewFormData>({
    resolver: zodResolver(reviewSchema), defaultValues: { rating: 5, title: '', review_text: '' },
  })

  useEffect(() => {
    if (!productId || !user) return
    Promise.all([
      getProduct(productId),
      supabase.from('purchases').select('id').eq('user_id', user.id).eq('product_id', productId).eq('status', 'completed').maybeSingle(),
    ]).then(([item, purchase]) => { setProduct(item); setPurchaseId(purchase.data?.id || null) })
      .catch(() => setFailure('Product or purchase information could not be loaded.')).finally(() => setLoading(false))
  }, [productId, user])

  async function submit(input: ReviewFormData) {
    if (!user || !productId) return
    setFailure('')
    try {
      setPhase('Saving your review securely…')
      const id = await createReview(productId, user.id, purchaseId, input)
      setPhase('Computing deterministic review signals and explanation…')
      try { await analyzeReview(id); navigate(`/analysis/${id}`) }
      catch { setFailure('Your review was saved, but analysis did not finish. You can retry safely from the analysis page.'); setTimeout(() => navigate(`/analysis/${id}`), 1400) }
    } catch (error) {
      const value = error as { code?: string; message?: string }
      setFailure(value.code === '23505' || value.message?.includes('duplicate') ? 'You have already reviewed this product.'
        : value.message?.includes('rate limit') ? 'You have reached the hourly review-submission limit. Please try again later.'
        : 'Your review could not be saved. Please try again.')
      setPhase('')
    }
  }

  if (loading) return <section className="page center"><div className="loader"/><p>Checking review eligibility…</p></section>
  if (!product) return <div className="page empty">{failure || 'Product not found.'}</div>
  return <section className="page narrow">
    <Link className="back" to={`/products/${productId}`}><ArrowLeft/> Back to product</Link>
    <div className="review-product"><img src={product.image_url} alt=""/><div><p className="eyebrow">Write a review</p><h1>{product.name}</h1><span className={purchaseId ? 'verified' : 'badge amber'}>{purchaseId ? 'Verified purchase' : 'Purchase not verified'}</span></div></div>
    <form className="form review-form" onSubmit={handleSubmit(submit)}>
      <fieldset><legend>Rating</legend><div className="rating-options">{[1, 2, 3, 4, 5].map(number => <label key={number}><input type="radio" value={number} {...register('rating', { valueAsNumber: true })}/><span><Star size={16}/>{number}</span></label>)}</div>{errors.rating && <small className="field-error">{errors.rating.message}</small>}</fieldset>
      <label>Review title<input {...register('title')} maxLength={100} placeholder="Summarise your experience"/>{errors.title && <small className="field-error">{errors.title.message}</small>}</label>
      <label>Your review<textarea rows={8} {...register('review_text')} maxLength={3000} placeholder="What did you use it for? What worked well or fell short?"/><span className="counter">{watch('review_text')?.length || 0}/3000</span>{errors.review_text && <small className="field-error">{errors.review_text.message}</small>}</label>
      <div className="notice"><Info/> Negative, short, or imperfectly written reviews are not automatically considered fake.</div>
      {failure && <div className="error" role="alert">{failure}</div>}
      <button className="button" disabled={isSubmitting}>{isSubmitting ? <><LoaderCircle className="spin"/> Analysing…</> : 'Submit for analysis'}</button>
      {phase && <p className="status">{phase}</p>}
    </form>
  </section>
}

export function AnalysisPage() {
  const { reviewId } = useParams()
  const [review, setReview] = useState<Review | null>(null)
  const [history, setHistory] = useState<TrustHistory | null>(null)
  const [loading, setLoading] = useState(true)
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    if (!reviewId) return
    setLoading(true)
    try {
      const item = await getReview(reviewId)
      setReview(item)
      setHistory(await getTrustHistory(item.product_id).catch(() => null))
      setError('')
    } catch { setError('This review could not be loaded or you do not have permission to view it.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [reviewId])

  async function retry() {
    if (!reviewId) return
    setRetrying(true)
    try { await analyzeReview(reviewId); await load() }
    catch { setError('Analysis retry failed. Please wait a moment and try again.') }
    finally { setRetrying(false) }
  }

  if (loading) return <section className="page center"><div className="loader"/><p>Loading analysis…</p></section>
  if (error && !review) return <section className="page empty"><AlertTriangle/><h1>Analysis unavailable</h1><p>{error}</p></section>
  if (!review) return null
  const product = review.products
  const prediction = review.model_prediction || review.ai_label
  const probability = review.model_probability ?? review.fake_probability
  const confidence = review.model_confidence ?? review.confidence_score
  const deterministicFailed = (review.analysis_status === 'failed' || review.analysis_status === 'not_started') && !prediction
  const explanation = (review.groq_explanation && typeof review.groq_explanation === 'object' ? review.groq_explanation : null) as ExplanationView | null
  const phrases = explanation?.highlightedPhrases || review.highlighted_phrases

  return <section className="page narrow">
    <Link className="back" to="/my-reviews"><ArrowLeft/> My Reviews</Link>
    <div className="analysis-hero"><div><p className="eyebrow">{product?.name || 'Product review'}</p><h1>{review.title}</h1><ClassificationBadge label={prediction}/><Badge value={review.moderation_status}/></div><div className="analysis-scores"><Metric label="Model probability" value={probability}/><Metric label="Authenticity" value={review.authenticity_score}/><Metric label="Model confidence" value={confidence}/></div></div>
    <article className="panel review-original"><div className="rating">{[1, 2, 3, 4, 5].map(number => <Star key={number} size={16} fill={number <= review.rating ? 'currentColor' : 'none'}/>)}</div><p>{review.review_text}</p><small>{review.is_verified_purchase ? 'Verified purchase' : 'Unverified purchase'} · {date(review.created_at)}{review.analyzed_at ? ` · Analysed ${date(review.analyzed_at)}` : ''}</small></article>
    <div className="disclaimer"><ShieldAlert/><div><b>This classification is a risk assessment based on measurable review, reviewer and product signals.</b><p>It supports moderation and is not definitive proof of fraud.</p></div></div>
    {review.analysis_status === 'processing' && !prediction && <div className="panel center"><LoaderCircle className="spin"/><h2>Deterministic analysis is in progress</h2><p>Your review is stored securely. Refresh shortly to view its result.</p></div>}
    {deterministicFailed && <div className="panel failed-state"><AlertTriangle/><div><h2>System prediction did not complete</h2><p>{review.analysis_error || error || 'The deterministic analysis was interrupted.'}</p><RetryButton retry={retry} retrying={retrying}/></div></div>}
    {prediction && <>
      <article className="panel analysis-section"><p className="eyebrow">1. System prediction</p><div className="prediction-row"><ClassificationBadge label={prediction}/><strong>{probability}% risk probability</strong><span>{confidence}% confidence</span></div><p>Produced by deterministic model <b>{review.classifier_model_version || review.model_name || 'ReviewGuard rules'}</b>. Groq cannot change this label or score.</p></article>
      <article className="panel analysis-section"><p className="eyebrow">2. Deterministic signals</p><h2>Measured evidence</h2>{review.detected_signals.length ? review.detected_signals.map((signal, index) => <div className="signal" key={`${signal.name}-${index}`}><AlertTriangle/><div><Badge value={signal.severity}/><h3>{signal.name}</h3><p>{signal.description}</p><blockquote>{signal.evidence}</blockquote></div></div>) : <div className="clean"><CheckCircle2/><p>No material warning signal crossed its configured threshold.</p></div>}</article>
      <article className="panel analysis-section"><p className="eyebrow">3. Groq explanation</p><h2>Plain-language interpretation</h2>{review.explanation_status === 'failed' ? <div className="failed-state"><AlertTriangle/><div><p>The deterministic prediction is safe, but the optional explanation provider did not complete.</p><RetryButton retry={retry} retrying={retrying}/></div></div> : <><p>{explanation?.customerFriendlyExplanation || explanation?.explanationSummary || review.explanation_summary}</p>{explanation?.conciseReasons?.length ? <ul className="reason-list">{explanation.conciseReasons.map(reason => <li key={reason}>{reason}</li>)}</ul> : null}{phrases.length ? <div><h3>Highlighted phrases</h3>{phrases.map((phrase, index) => <div className="phrase" key={`${phrase.phrase}-${index}`}><Badge value={phrase.risk}/><q>{phrase.phrase}</q><p>{phrase.reason}</p></div>)}</div> : null}{explanation?.limitations && <p className="fine"><Info/>{explanation.limitations}</p>}</>}</article>
      <article className="panel analysis-section"><p className="eyebrow">4. Administrator final decision</p><h2>{review.final_label ? 'Human review recorded' : 'Awaiting human review'}</h2>{review.final_label ? <><Badge value={review.final_label}/><p>The administrator decision is stored separately from the original system prediction.</p></> : <p>No administrator has overridden or confirmed this prediction. The review remains subject to moderation.</p>}</article>
    </>}
    {product && <TrustBreakdown product={product} history={history}/>} 
  </section>
}

function RetryButton({ retry, retrying }: { retry: () => Promise<void>; retrying: boolean }) {
  return <button className="button" onClick={() => void retry()} disabled={retrying}><RefreshCw/>{retrying ? 'Retrying…' : 'Retry analysis'}</button>
}

function Metric({ label, value }: { label: string; value: number | null }) {
  return <div><strong>{value == null ? '—' : `${value}%`}</strong><span>{label}</span></div>
}

function TrustBreakdown({ product, history }: { product: Product; history: TrustHistory | null }) {
  return <article className="panel trust-breakdown"><div><p className="eyebrow">Product trust breakdown</p><h2>{product.name}</h2>{history ? <div className="component-grid">
    <span>Verified purchases <b>{history.verified_purchase_score ?? history.verified_purchase_component}%</b></span>
    <span>Genuine reviews <b>{history.genuine_review_score ?? history.authenticity_component}%</b></span>
    <span>Rating consistency <b>{history.rating_consistency_component}%</b></span>
    <span>Reviewer credibility <b>{history.reviewer_credibility_component ?? 50}%</b></span>
    <span>Review quality <b>{history.review_quality_component ?? 50}%</b></span>
    <span>Seller reliability <b>{history.seller_reliability_component ?? 50}%</b></span>
  </div> : <p>Trust components will appear after a completed recalculation.</p>}</div><ScoreRing score={product.trust_score} size="lg"/></article>
}

export function MyReviewsPage() {
  const { user } = useAuth()
  const [reviews, setReviews] = useState<Review[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => { if (user) getOwnReviews(user.id).then(setReviews).catch(() => setError('Your reviews could not be loaded.')).finally(() => setLoading(false)) }, [user])
  return <section className="page"><div className="page-title"><p className="eyebrow">Your contributions</p><h1>My Reviews</h1></div>{loading ? <div className="review-list">{[1, 2, 3].map(value => <div className="skeleton review-skeleton" key={value}/>)}</div> : error ? <div className="error">{error}</div> : reviews.length ? <div className="review-list">{reviews.map(review => <div key={review.id}><ReviewCard review={review} showAnalysis/><div className="row-actions"><Badge value={review.analysis_status}/><Link className="text-link" to={`/analysis/${review.id}`}>{review.analysis_status === 'failed' ? 'Retry analysis' : 'View Analysis'}</Link></div></div>)}</div> : <div className="empty"><h2>No reviews yet</h2><p>Your submitted reviews will appear here.</p><Link className="button" to="/products">Browse products</Link></div>}</section>
}
