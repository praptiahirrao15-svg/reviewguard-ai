import { AlertTriangle, Box, Mail, MessageSquare, RefreshCw, ShieldCheck, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AdminNav } from '../components/admin/AdminNav'
import { Badge } from '../components/common/Badge'
import { ScoreRing } from '../components/common/ScoreRing'
import { supabase } from '../lib/supabase'
import { analyzeReview } from '../services/reviews'
import { ADMIN_ALERT_SELECT, ADMIN_REVIEW_SELECT, adminLoadErrorMessage } from '../services/admin'
import { date } from '../lib/utils'
import type { EmailAlert, Product, Review, TrustHistory } from '../types'

async function loadAdmin() {
  const [products, reviews, users, sellers, alerts, history] = await Promise.all([
    supabase.from('products').select('*').order('trust_score'),
    supabase.from('reviews').select(ADMIN_REVIEW_SELECT).order('created_at', { ascending: false }),
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'seller'),
    supabase.from('email_alerts').select(ADMIN_ALERT_SELECT).order('created_at', { ascending: false }),
    supabase.from('trust_score_history').select('*').order('calculated_at', { ascending: true }).limit(100),
  ])
  const error = products.error || reviews.error || users.error || sellers.error || alerts.error || history.error
  if (error) throw error
  return { products: (products.data || []) as Product[], reviews: (reviews.data || []) as Review[], users: users.count || 0, sellers: sellers.count || 0, alerts: (alerts.data || []) as EmailAlert[], history: (history.data || []) as TrustHistory[] }
}

export function AdminOverview() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadAdmin>> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { loadAdmin().then(setData).catch(error => setError(adminLoadErrorMessage(error))) }, [])
  if (!data) return <section className="page center">{error ? <p className="error">{error}</p> : <><div className="loader"/><p>Loading administrator analytics…</p></>}</section>
  const label = (review: Review) => review.final_label || review.model_prediction || review.ai_label
  const genuine = data.reviews.filter(review => label(review) === 'genuine').length
  const suspicious = data.reviews.filter(review => label(review) === 'suspicious').length
  const fake = data.reviews.filter(review => label(review) === 'likely_fake').length
  const pending = data.reviews.filter(review => review.moderation_status === 'pending').length
  const average = Math.round(data.products.reduce((sum, product) => sum + product.trust_score, 0) / Math.max(data.products.length, 1))
  const pie = [{ name: 'Genuine', value: genuine, color: '#16a34a' }, { name: 'Suspicious', value: suspicious, color: '#d97706' }, { name: 'Likely fake', value: fake, color: '#dc2626' }]
  const stats = [[Box, 'Products', data.products.length], [Users, 'Users', data.users], [Users, 'Sellers', data.sellers], [MessageSquare, 'Reviews', data.reviews.length], [ShieldCheck, 'Genuine', genuine], [AlertTriangle, 'Suspicious', suspicious], [AlertTriangle, 'Likely fake', fake], [MessageSquare, 'Pending', pending], [ShieldCheck, 'Avg trust', average], [AlertTriangle, 'High risk', data.products.filter(product => product.trust_score < 40).length], [Mail, 'Emails sent', data.alerts.filter(alert => alert.delivery_status === 'sent').length]] as const
  const hasClassifications = genuine + suspicious + fake > 0
  return <section className="page"><div className="page-title"><p className="eyebrow">Moderation command centre</p><h1>Administrator overview</h1><p>Live reputation health and moderation priorities from Supabase.</p></div><AdminNav/><div className="stats admin-stats">{stats.map(([Icon, title, value]) => <article key={title}><Icon/><span><b>{value}</b>{title}</span></article>)}</div><div className="admin-grid"><article className="panel chart"><h2>Review classifications</h2>{hasClassifications ? <ResponsiveContainer width="100%" height={260}><PieChart><Pie data={pie} dataKey="value" innerRadius={65} outerRadius={95}>{pie.map(item => <Cell key={item.name} fill={item.color}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer> : <p>No classified reviews yet.</p>}</article><article className="panel"><h2>Lowest product trust</h2>{data.products.slice(0, 5).map(product => <div className="low-product" key={product.id}><ScoreRing score={product.trust_score} size="sm"/><span><b>{product.name}</b><small>{product.trust_level}</small></span><Link to="/admin/products">Review</Link></div>)}{!data.products.length && <p>No products are available.</p>}</article></div><div className="admin-grid"><RiskTable reviews={data.reviews.filter(review => (review.model_probability ?? review.fake_probability ?? 0) >= 61).slice(0, 5)}/><article className="panel"><h2>Recent email alerts</h2>{data.alerts.slice(0, 5).map(alert => <div className="low-product" key={alert.id}><Mail/><span><b>{alert.products?.name || 'Review alert'}</b><small>{alert.alert_type} · {date(alert.created_at)}</small></span><Badge value={alert.delivery_status}/></div>)}{!data.alerts.length && <p>No email alerts have been recorded.</p>}</article></div></section>
}

function RiskTable({ reviews }: { reviews: Review[] }) {
  return <article className="panel"><h2>Recent high-risk reviews</h2>{reviews.map(review => <div className="low-product" key={review.id}><AlertTriangle/><span><b>{review.title}</b><small>{review.products?.name} · {review.model_probability ?? review.fake_probability}% risk</small></span><Link to={`/admin/reviews/${review.id}`}>Investigate</Link></div>)}{!reviews.length && <p>No high-risk reviews.</p>}</article>
}

export function AdminReviews() {
  const [reviews, setReviews] = useState<Review[]>([])
  const [label, setLabel] = useState('all')
  const [status, setStatus] = useState('all')
  const [verified, setVerified] = useState('all')
  const [productId, setProductId] = useState('all')
  const [fromDate, setFromDate] = useState('')
  const [error, setError] = useState('')
  async function load() {
    const { data, error: queryError } = await supabase.from('reviews').select(ADMIN_REVIEW_SELECT).order('created_at', { ascending: false })
    if (queryError) setError(adminLoadErrorMessage(queryError, 'reviews')); else { setError(''); setReviews((data || []) as Review[]) }
  }
  useEffect(() => { void load() }, [])
  const productOptions = [...new Map(reviews.filter(review => review.products).map(review => [review.product_id, review.products!.name])).entries()]
  const shown = reviews.filter(review => (label === 'all' || (review.final_label || review.model_prediction || review.ai_label) === label) && (status === 'all' || review.moderation_status === status) && (verified === 'all' || review.is_verified_purchase === (verified === 'yes')) && (productId === 'all' || review.product_id === productId) && (!fromDate || review.created_at.slice(0, 10) >= fromDate))
  async function rerun(id: string) { try { await analyzeReview(id); await load() } catch { setError('Analysis could not be rerun.') } }
  return <section className="page"><div className="page-title"><p className="eyebrow">Human oversight</p><h1>Review moderation</h1><p>Open an investigation to record an audited decision; no quick action can overwrite the model result.</p></div><AdminNav/>{error && <div className="error">{error}</div>}<div className="filters"><select aria-label="Classification filter" value={label} onChange={event => setLabel(event.target.value)}><option value="all">All classifications</option><option value="genuine">Genuine</option><option value="suspicious">Suspicious</option><option value="likely_fake">Likely fake</option></select><select aria-label="Status filter" value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option>{['pending', 'approved', 'flagged', 'rejected'].map(value => <option key={value}>{value}</option>)}</select><select aria-label="Product filter" value={productId} onChange={event => setProductId(event.target.value)}><option value="all">All products</option>{productOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><select aria-label="Verified filter" value={verified} onChange={event => setVerified(event.target.value)}><option value="all">All purchases</option><option value="yes">Verified</option><option value="no">Unverified</option></select><label>From<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)}/></label></div><div className="table-wrap"><table><thead><tr><th>Review / customer</th><th>Product</th><th>System / final</th><th>Analysis</th><th>Status</th><th>Actions</th></tr></thead><tbody>{shown.map(review => <tr key={review.id}><td><b>{review.title}</b><small>{review.profiles?.full_name} · credibility {review.profiles?.credibility_score ?? 50}</small></td><td>{review.products?.name}</td><td><Badge value={review.model_prediction || review.ai_label}/><small>{review.model_probability ?? review.fake_probability ?? '—'}% · final {review.final_label?.replaceAll('_', ' ') || 'pending'}</small></td><td><Badge value={review.analysis_status}/></td><td><Badge value={review.moderation_status}/></td><td><div className="table-actions"><Link to={`/admin/reviews/${review.id}`}>Investigate</Link><button onClick={() => void rerun(review.id)}><RefreshCw/>Rerun</button></div></td></tr>)}{!shown.length && !error && <tr><td colSpan={6}>No reviews match the selected filters.</td></tr>}</tbody></table></div></section>
}

export function AdminAnalytics() {
  const [history, setHistory] = useState<TrustHistory[]>([])
  const [reviews, setReviews] = useState<Review[]>([])
  const [error, setError] = useState('')
  useEffect(() => { Promise.all([supabase.from('trust_score_history').select('*').order('calculated_at').limit(100), supabase.from('reviews').select('*').order('created_at')]).then(([historyResult, reviewResult]) => { const queryError = historyResult.error || reviewResult.error; if (queryError) setError(adminLoadErrorMessage(queryError)); else { setHistory((historyResult.data || []) as TrustHistory[]); setReviews((reviewResult.data || []) as Review[]) } }).catch(queryError => setError(adminLoadErrorMessage(queryError))) }, [])
  const byDay = useMemo(() => Object.values(reviews.reduce<Record<string, { day: string; reviews: number; genuine: number; risk: number }>>((accumulator, review) => { const day = review.created_at.slice(0, 10); accumulator[day] ||= { day, reviews: 0, genuine: 0, risk: 0 }; accumulator[day].reviews++; if ((review.final_label || review.model_prediction || review.ai_label) === 'genuine') accumulator[day].genuine++; else accumulator[day].risk++; return accumulator }, {})), [reviews])
  return <section className="page"><div className="page-title"><p className="eyebrow">Reputation intelligence</p><h1>Trust-score analytics</h1></div><AdminNav/>{error && <div className="error">{error}</div>}<div className="admin-grid"><article className="panel chart"><h2>Trust score history</h2>{history.length ? <ResponsiveContainer width="100%" height={300}><LineChart data={history}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="calculated_at" tickFormatter={value => String(value).slice(5, 10)}/><YAxis domain={[0, 100]}/><Tooltip/><Line dataKey="trust_score" stroke="#0f766e" strokeWidth={3}/></LineChart></ResponsiveContainer> : !error && <p>No trust-score history is available.</p>}</article><article className="panel chart"><h2>Reviews over time</h2>{byDay.length ? <ResponsiveContainer width="100%" height={300}><BarChart data={byDay}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="day"/><YAxis/><Tooltip/><Bar dataKey="genuine" stackId="a" fill="#16a34a"/><Bar dataKey="risk" stackId="a" fill="#d97706"/></BarChart></ResponsiveContainer> : !error && <p>No review activity is available.</p>}</article></div></section>
}

export function AdminEmailAlerts() {
  const [alerts, setAlerts] = useState<EmailAlert[]>([])
  const [error, setError] = useState('')
  useEffect(() => { supabase.from('email_alerts').select(ADMIN_ALERT_SELECT).order('created_at', { ascending: false }).then(({ data, error: queryError }) => queryError ? setError('Email alerts could not be loaded.') : setAlerts((data || []) as EmailAlert[])) }, [])
  return <section className="page"><div className="page-title"><p className="eyebrow">Delivery audit</p><h1>Email alerts</h1></div><AdminNav/>{error && <div className="error">{error}</div>}<div className="table-wrap"><table><thead><tr><th>Date</th><th>Product</th><th>Review</th><th>Alert type</th><th>Recipient</th><th>Delivery</th><th>Error</th></tr></thead><tbody>{alerts.map(alert => <tr key={alert.id}><td>{date(alert.created_at)}</td><td>{alert.products?.name || '—'}</td><td>{alert.reviews?.title || alert.review_id || '—'}</td><td>{alert.alert_type.replaceAll('_', ' ')}</td><td>{alert.recipient_email}</td><td><Badge value={alert.delivery_status}/></td><td>{alert.error_message || '—'}</td></tr>)}</tbody></table></div></section>
}
