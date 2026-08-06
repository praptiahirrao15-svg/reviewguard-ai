import { AlertCircle, ArrowLeft, Check, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ReviewCard } from '../components/reviews/ReviewCard'
import { ScoreRing } from '../components/common/ScoreRing'
import { money } from '../lib/utils'
import { getProduct, getProductReviews } from '../services/products'
import { useAuth } from '../features/auth/AuthContext'
import type { Product, Review } from '../types'

export default function ProductDetailPage() {
  const { id } = useParams()
  const { profile } = useAuth()
  const [product, setProduct] = useState<Product | null>(null)
  const [reviews, setReviews] = useState<Review[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reviewError, setReviewError] = useState('')
  useEffect(() => {
    if (!id) return
    setLoading(true)
    setError('')
    setReviewError('')
    getProduct(id)
      .then(async item => {
        setProduct(item)
        try { setReviews(await getProductReviews(id, profile?.role === 'admin')) }
        catch { setReviews([]); setReviewError('Approved reviews could not be loaded.') }
      })
      .catch(() => { setProduct(null); setError('This product could not be loaded.') })
      .finally(() => setLoading(false))
  }, [id, profile?.role])
  if (loading) return <section className="page center"><div className="loader"/><p>Loading product trust data…</p></section>
  if (error || !product) return <section className="page empty"><AlertCircle/><h1>Product not found</h1><p>{error}</p><Link className="button" to="/products">Return to products</Link></section>
  const verified = reviews.length ? Math.round(reviews.filter(review => review.is_verified_purchase).length / reviews.length * 100) : 0
  return <section className="page">
    <Link className="back" to="/products"><ArrowLeft/> Back to catalogue</Link>
    <div className="detail">
      <img src={product.image_url} alt={product.name}/>
      <div><p className="eyebrow">{product.brand}</p><h1>{product.name}</h1>{product.seller_display_name && <p className="seller-name">Sold by {product.seller_display_name}</p>}<div className="rating"><Star fill="currentColor"/> <b>{product.average_rating || '—'}</b> <span>{product.total_reviews} reviews</span></div><p>{product.description}</p><h2>{money(product.price)}</h2><Link className="button" to={`/submit-review/${product.id}`}>Write a Review</Link><p className="fine"><Check/> Purchase status is verified automatically from order records.</p></div>
      <aside className="trust-panel"><ScoreRing score={product.trust_score} size="lg"/><h2>{product.trust_level}</h2><p>25% verified purchases, 25% genuine reviews, 15% rating consistency, 15% reviewer credibility, 10% review quality, and 10% seller reliability.</p><dl><div><dt>Genuine</dt><dd>{product.genuine_reviews}</dd></div><div><dt>Suspicious</dt><dd>{product.suspicious_reviews}</dd></div><div><dt>Likely fake</dt><dd>{product.likely_fake_reviews ?? product.fake_reviews}</dd></div><div><dt>Verified purchases</dt><dd>{verified}%</dd></div></dl></aside>
    </div>
    <div className="reviews-section"><div className="section-head"><div><p className="eyebrow">Customer evidence</p><h2>{profile?.role === 'admin' ? 'All reviews' : 'Approved reviews'}</h2></div></div>{reviewError ? <div className="notice">{reviewError}</div> : reviews.length ? reviews.map(review => <ReviewCard key={review.id} review={review} showAnalysis={profile?.role === 'admin'}/>) : <div className="empty"><h3>No reviews to display yet</h3><p>Be the first eligible customer to share a detailed experience.</p></div>}</div>
  </section>
}
