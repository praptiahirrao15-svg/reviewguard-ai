import { AlertTriangle, Box, MessageSquare, ShieldCheck, Star, TrendingDown } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge } from '../../components/common/Badge'
import { ScoreRing } from '../../components/common/ScoreRing'
import { SellerNav } from '../../components/seller/SellerNav'
import { useAuth } from '../../features/auth/AuthContext'
import { date } from '../../lib/utils'
import { getSellerNotifications, getSellerProducts, getSellerReviews, getSellerTrustHistory } from '../../services/seller'
import type { Notification, Product, Review, TrustHistory } from '../../types'

interface SellerData { products: Product[]; reviews: Review[]; history: TrustHistory[]; alerts: Notification[] }

export default function SellerDashboardPage() {
  const { user, profile } = useAuth()
  const [data, setData] = useState<SellerData | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user) return
    Promise.all([getSellerProducts(user.id), getSellerReviews(user.id), getSellerTrustHistory(user.id), getSellerNotifications(user.id)])
      .then(([products, reviews, history, alerts]) => setData({ products, reviews, history, alerts }))
      .catch(() => setError('Seller analytics could not be loaded. Please retry shortly.'))
  }, [user])

  const ratingDistribution = useMemo(() => [1, 2, 3, 4, 5].map(rating => ({ rating: `${rating} star`, reviews: data?.reviews.filter(review => review.rating === rating).length || 0 })), [data])
  if (!data) return <section className="page center">{error ? <div className="error">{error}</div> : <><div className="loader"/><p>Loading seller analytics…</p></>}</section>

  const label = (review: Review) => review.model_prediction || review.ai_label
  const genuine = data.reviews.filter(review => label(review) === 'genuine').length
  const suspicious = data.reviews.filter(review => label(review) === 'suspicious').length
  const likelyFake = data.reviews.filter(review => label(review) === 'likely_fake').length
  const averageTrust = Math.round(data.products.reduce((sum, product) => sum + product.trust_score, 0) / Math.max(data.products.length, 1))
  const recentRisk = data.reviews.filter(review => label(review) === 'suspicious' || label(review) === 'likely_fake').slice(0, 5)
  const lowTrust = [...data.products].filter(product => product.trust_score < 60).sort((a, b) => a.trust_score - b.trust_score).slice(0, 5)
  const stats = [
    [Box, 'Owned products', data.products.length], [MessageSquare, 'Total reviews', data.reviews.length],
    [ShieldCheck, 'Genuine', genuine], [AlertTriangle, 'Suspicious', suspicious],
    [TrendingDown, 'Likely fake', likelyFake], [Star, 'Average trust', averageTrust],
  ] as const

  return <section className="page">
    <div className="dashboard-welcome"><div><p className="eyebrow">Seller workspace</p><h1>Welcome, {profile?.full_name}</h1><p>Monitor only the products and review signals associated with your seller account.</p></div><Link className="button" to="/seller/products/new">Add product</Link></div>
    <SellerNav/>
    {error && <div className="error">{error}</div>}
    <div className="stats seller-stats">{stats.map(([Icon, title, value]) => <article key={title}><Icon/><span><b>{value}</b>{title}</span></article>)}</div>
    <div className="admin-grid">
      <article className="panel chart"><h2>Rating distribution</h2><ResponsiveContainer width="100%" height={270}><BarChart data={ratingDistribution}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="rating"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="reviews" fill="#0f766e" radius={[5, 5, 0, 0]}/></BarChart></ResponsiveContainer></article>
      <article className="panel chart"><h2>Product trust trend</h2>{data.history.length ? <ResponsiveContainer width="100%" height={270}><LineChart data={data.history}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="calculated_at" tickFormatter={value => String(value).slice(5, 10)}/><YAxis domain={[0, 100]}/><Tooltip/><Line dataKey="trust_score" stroke="#0f766e" strokeWidth={3} dot={false}/></LineChart></ResponsiveContainer> : <Empty text="Trust history will appear after owned products are scored."/>}</article>
    </div>
    <div className="admin-grid">
      <article className="panel"><h2>Recent suspicious reviews</h2>{recentRisk.map(review => <div className="low-product" key={review.id}><AlertTriangle/><span><b>{review.title}</b><small>{review.products?.name} · {review.model_probability ?? review.fake_probability ?? 0}% risk</small></span><Badge value={label(review)}/></div>)}{!recentRisk.length && <Empty text="No suspicious reviews have been detected for your products."/>}</article>
      <article className="panel"><h2>Low-trust products</h2>{lowTrust.map(product => <div className="low-product" key={product.id}><ScoreRing score={product.trust_score} size="sm"/><span><b>{product.name}</b><small>{product.trust_level}</small></span><Link to={`/seller/products/${product.id}/edit`}>Review</Link></div>)}{!lowTrust.length && <Empty text="No owned products are currently below the trusted range."/>}</article>
    </div>
    <article className="panel"><div className="section-head"><div><h2>Recent alerts</h2><p>In-app risk notifications for your catalogue.</p></div><Link to="/seller/alerts">View all</Link></div>{data.alerts.slice(0, 5).map(alert => <div className="low-product" key={alert.id}><AlertTriangle/><span><b>{alert.title}</b><small>{alert.message} · {date(alert.created_at)}</small></span>{!alert.read_at && <Badge value="pending"/>}</div>)}{!data.alerts.length && <Empty text="No seller alerts have been generated yet."/>}</article>
  </section>
}

function Empty({ text }: { text: string }) {
  return <p className="seller-empty">{text}</p>
}
