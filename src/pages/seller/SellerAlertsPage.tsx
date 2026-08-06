import { Bell, CheckCircle2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../components/common/Badge'
import { SellerNav } from '../../components/seller/SellerNav'
import { useAuth } from '../../features/auth/AuthContext'
import { date } from '../../lib/utils'
import { getSellerNotifications, markNotificationRead } from '../../services/seller'
import type { Notification } from '../../types'

export default function SellerAlertsPage() {
  const { user } = useAuth()
  const [alerts, setAlerts] = useState<Notification[]>([])
  const [error, setError] = useState('')
  useEffect(() => { if (user) getSellerNotifications(user.id).then(setAlerts).catch(() => setError('Seller alerts could not be loaded.')) }, [user])

  async function markRead(alert: Notification) {
    try { await markNotificationRead(alert.id); setAlerts(items => items.map(item => item.id === alert.id ? { ...item, read_at: new Date().toISOString() } : item)) }
    catch { setError('The alert could not be marked as read.') }
  }

  return <section className="page">
    <div className="page-title"><p className="eyebrow">Seller monitoring</p><h1>Alerts</h1><p>High-risk review and declining-trust notifications for your owned products.</p></div>
    <SellerNav/>
    {error && <div className="error">{error}</div>}
    {alerts.length ? <div className="review-list">{alerts.map(alert => <article className={`panel notification ${alert.read_at ? 'read' : ''}`} key={alert.id}><Bell/><div><div className="section-head"><div><h2>{alert.title}</h2><small>{date(alert.created_at)}</small></div><Badge value={alert.read_at ? 'completed' : 'pending'}/></div><p>{alert.message}</p><div className="table-actions">{alert.action_url && <Link to={alert.action_url}>Open details</Link>}{!alert.read_at && <button onClick={() => void markRead(alert)}><CheckCircle2/>Mark read</button>}</div></div></article>)}</div> : <div className="panel empty"><Bell/><h2>No alerts</h2><p>New product-risk notifications will appear here when the analysis workflow creates them.</p></div>}
  </section>
}
