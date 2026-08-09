import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge } from '../../components/common/Badge'
import { SellerNav } from '../../components/seller/SellerNav'
import { useAuth } from '../../features/auth/AuthContext'
import { getSellerAnomalies, getSellerProducts, getSellerReviews, getSellerTrustHistory } from '../../services/seller'
import type { Product, Review, ReviewAnomalySnapshot, TrustHistory } from '../../types'

export default function SellerAnalyticsPage() {
  const { user } = useAuth()
  const [products, setProducts] = useState<Product[]>([])
  const [reviews, setReviews] = useState<Review[]>([])
  const [history, setHistory] = useState<TrustHistory[]>([])
  const [anomalies, setAnomalies] = useState<ReviewAnomalySnapshot[]>([])
  const [productId, setProductId] = useState('all')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user) return
    Promise.all([getSellerProducts(user.id), getSellerReviews(user.id), getSellerTrustHistory(user.id), getSellerAnomalies(user.id)])
      .then(([ownedProducts, ownedReviews, ownedHistory, ownedAnomalies]) => { setProducts(ownedProducts); setReviews(ownedReviews); setHistory(ownedHistory); setAnomalies(ownedAnomalies) })
      .catch(() => setError('Seller analytics could not be loaded.'))
  }, [user])

  const shownReviews = useMemo(() => reviews.filter(review => productId === 'all' || review.product_id === productId), [productId, reviews])
  const shownHistory = useMemo(() => history.filter(item => productId === 'all' || item.product_id === productId), [history, productId])
  const latestTrust = shownHistory[shownHistory.length - 1]
  const shownAnomalies = anomalies.filter(item => productId === 'all' || item.reviews?.product_id === productId)
  const anomalyByProduct = products.filter(product => productId === 'all' || product.id === productId).map(product => {
    const snapshots = shownAnomalies.filter(item => item.reviews?.product_id === product.id)
    const latest = snapshots[0]
    return { name: product.name, anomaly: Math.max(0, ...snapshots.map(item => item.anomaly_score)), burst: latest?.product_reviews_last_day ?? 0,
      ratingShift: latest?.product_rating_shift ?? 0, similarity: latest?.maximum_similarity_score ?? 0,
      verifiedRatio: latest?.product_verified_ratio ?? 0 }
  }).sort((left, right) => right.anomaly - left.anomaly)
  const productBreakdown = products.filter(product => productId === 'all' || product.id === productId).map(product => ({
    name: product.name.length > 20 ? `${product.name.slice(0, 20)}…` : product.name,
    genuine: reviews.filter(review => review.product_id === product.id && (review.model_prediction || review.ai_label) === 'genuine').length,
    suspicious: reviews.filter(review => review.product_id === product.id && (review.model_prediction || review.ai_label) === 'suspicious').length,
    likelyFake: reviews.filter(review => review.product_id === product.id && (review.model_prediction || review.ai_label) === 'likely_fake').length,
  }))

  return <section className="page">
    <div className="page-title"><p className="eyebrow">Seller intelligence</p><h1>Review and trust analytics</h1><p>All charts are scoped by database policies to products owned by your seller account.</p></div>
    <SellerNav/>
    {error && <div className="error">{error}</div>}
    <div className="filters"><select aria-label="Product filter" value={productId} onChange={event => setProductId(event.target.value)}><option value="all">All owned products</option>{products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></div>
    <div className="admin-grid">
      <article className="panel chart"><h2>Trust-score history</h2>{shownHistory.length ? <ResponsiveContainer width="100%" height={310}><LineChart data={shownHistory}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="calculated_at" tickFormatter={value => String(value).slice(5, 10)}/><YAxis domain={[0, 100]}/><Tooltip/><Line type="monotone" dataKey="trust_score" stroke="#0f766e" strokeWidth={3}/></LineChart></ResponsiveContainer> : <p className="seller-empty">No trust history is available for this selection.</p>}</article>
      <article className="panel chart"><h2>Review classifications by product</h2>{productBreakdown.length ? <ResponsiveContainer width="100%" height={310}><BarChart data={productBreakdown}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name"/><YAxis allowDecimals={false}/><Tooltip/><Legend/><Bar dataKey="genuine" stackId="reviews" fill="#16a34a"/><Bar dataKey="suspicious" stackId="reviews" fill="#d97706"/><Bar dataKey="likelyFake" name="Likely fake" stackId="reviews" fill="#dc2626"/></BarChart></ResponsiveContainer> : <p className="seller-empty">Add a product to begin analytics.</p>}</article>
    </div>
    {latestTrust && <article className="panel"><h2>Latest six-component trust breakdown</h2><div className="component-grid"><span>Verified purchases <b>{latestTrust.verified_purchase_score ?? latestTrust.verified_purchase_component}%</b></span><span>Genuine reviews <b>{latestTrust.genuine_review_score ?? latestTrust.authenticity_component}%</b></span><span>Rating consistency <b>{latestTrust.rating_consistency_component}%</b></span><span>Reviewer credibility <b>{latestTrust.reviewer_credibility_component ?? 50}%</b></span><span>Review quality <b>{latestTrust.review_quality_component ?? 50}%</b></span><span>Seller reliability <b>{latestTrust.seller_reliability_component ?? 50}%</b></span></div></article>}
    <article className="panel"><h2>Owned-product anomaly indicators</h2>{anomalyByProduct.some(item => item.anomaly > 0 || item.burst > 0) ? anomalyByProduct.slice(0, 8).map(item => <div className="low-product" key={item.name}><AlertTriangle/><span><b>{item.name}</b><small>{item.burst} reviews/day · rating shift {item.ratingShift >= 0 ? '+' : ''}{item.ratingShift} · similar wording {item.similarity}% · verified {item.verifiedRatio}%</small></span><Badge value={`${item.anomaly}/100`}/></div>) : <p className="seller-empty">No anomaly snapshots are available for owned products.</p>}</article>
    <article className="panel"><h2>Recent review signals</h2>{shownReviews.slice(0, 12).map(review => <div className="low-product" key={review.id}>{(review.model_prediction || review.ai_label) === 'genuine' ? <ShieldCheck/> : <AlertTriangle/>}<span><b>{review.title}</b><small>{review.products?.name} · {review.rating}/5 · {review.is_verified_purchase ? 'Verified' : 'Unverified'} · Reviewer credibility {review.review_feature_analysis?.reviewer_credibility_score ?? 50}/100</small></span><Badge value={review.model_prediction || review.ai_label || review.analysis_status}/></div>)}{!shownReviews.length && <p className="seller-empty">No reviews are available for this selection.</p>}</article>
  </section>
}
