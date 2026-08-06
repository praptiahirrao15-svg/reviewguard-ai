import { AlertTriangle, CheckCircle2, Gauge, MessageSquare, RefreshCw, ShieldCheck, ShoppingBag } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { useAuth } from '../features/auth/AuthContext'
import { analyzeReview, getOwnReviews } from '../services/reviews'
import { supabase } from '../lib/supabase'
import { Badge } from '../components/common/Badge'
import { date } from '../lib/utils'
import type { Review } from '../types'
import { credibilityLevel } from '../trust-score/credibility'

export default function DashboardPage() {
  const { user, profile } = useAuth()
  const [reviews, setReviews] = useState<Review[]>([])
  const [purchases, setPurchases] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!user) return
    Promise.all([getOwnReviews(user.id), supabase.from('purchases').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'completed')])
      .then(([items, purchaseResult]) => { setReviews(items); setPurchases(purchaseResult.count || 0) })
      .catch(() => setError('Dashboard data could not be loaded.')).finally(() => setLoading(false))
  }, [user])
  const counts = useMemo(() => ({
    genuine: reviews.filter(review => (review.model_prediction || review.ai_label) === 'genuine').length,
    suspicious: reviews.filter(review => (review.model_prediction || review.ai_label) === 'suspicious').length,
    fake: reviews.filter(review => (review.model_prediction || review.ai_label) === 'likely_fake').length,
    verified: reviews.filter(review => review.is_verified_purchase).length,
    pending: reviews.filter(review => review.moderation_status === 'pending').length,
    average: Math.round(reviews.filter(review => review.authenticity_score != null).reduce((sum, review) => sum + (review.authenticity_score || 0), 0) / Math.max(reviews.filter(review => review.authenticity_score != null).length, 1)),
  }), [reviews])
  const chart = [{ name: 'Genuine', value: counts.genuine, color: '#16a34a' }, { name: 'Suspicious', value: counts.suspicious, color: '#d97706' }, { name: 'Likely fake', value: counts.fake, color: '#dc2626' }]
  async function retry(id: string) { try { await analyzeReview(id); setReviews(await getOwnReviews(user!.id)) } catch { setError('The analysis retry failed. Please try again shortly.') } }
  if (loading) return <section className="page center"><div className="loader"/><p>Loading your review intelligence…</p></section>
  const credibility = Math.round(profile?.credibility_score ?? 50)
  const stats = [[MessageSquare, 'Total reviews', reviews.length], [CheckCircle2, 'Genuine', counts.genuine], [AlertTriangle, 'Suspicious', counts.suspicious], [ShieldCheck, 'Likely fake', counts.fake], [ShoppingBag, 'Verified purchases', purchases], [Gauge, 'Credibility', credibility]] as const
  return <section className="page">
    <div className="dashboard-welcome"><div><p className="eyebrow">Customer dashboard</p><h1>Welcome back{profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}</h1><p>Your real review history, deterministic predictions, and reviewer credibility from Supabase.</p></div><Link className="button" to="/products">Review a product</Link></div>
    {error && <div className="error">{error}</div>}
    <div className="stats dashboard-stats">{stats.map(([Icon, label, value]) => <article key={label}><Icon/><span><b>{value}</b>{label}</span></article>)}</div>
    <div className="admin-grid"><article className="panel chart"><h2>Review classifications</h2>{reviews.length ? <ResponsiveContainer width="100%" height={250}><PieChart><Pie data={chart} dataKey="value" innerRadius={58} outerRadius={88}>{chart.map(item => <Cell key={item.name} fill={item.color}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer> : <p>No analysed reviews yet.</p>}<div className="metric-inline"><span>Average authenticity <b>{counts.average || '—'}%</b></span><span>Pending moderation <b>{counts.pending}</b></span><span>Credibility level <b>{credibilityLevel(credibility)}</b></span></div></article><article className="panel"><h2>Products reviewed</h2>{reviews.slice(0, 5).map(review => <div className="low-product" key={review.id}><span><b>{review.products?.name}</b><small>Trust score {review.products?.trust_score}/100</small></span><Badge value={review.analysis_status}/></div>)}{!reviews.length && <p>No products reviewed yet.</p>}</article></div>
    <article className="panel"><div className="section-head"><h2>Recent reviews</h2><Link to="/my-reviews">View all</Link></div><div className="table-wrap"><table><thead><tr><th>Product</th><th>Rating</th><th>Date</th><th>System prediction</th><th>Authenticity</th><th>Moderation</th><th>Action</th></tr></thead><tbody>{reviews.slice(0, 8).map(review => <tr key={review.id}><td>{review.products?.name}</td><td>{review.rating}/5</td><td>{date(review.created_at)}</td><td><Badge value={review.model_prediction || review.ai_label}/></td><td>{review.authenticity_score == null ? '—' : `${review.authenticity_score}%`}</td><td><Badge value={review.moderation_status}/></td><td>{review.analysis_status === 'failed' ? <button className="text-link" onClick={() => void retry(review.id)}><RefreshCw/>Retry</button> : <Link to={`/analysis/${review.id}`}>View Analysis</Link>}</td></tr>)}</tbody></table></div></article>
  </section>
}
