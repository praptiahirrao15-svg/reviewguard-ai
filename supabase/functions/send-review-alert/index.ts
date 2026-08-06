import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { escapeHtml } from '../_shared/alert-utils.ts'
import { corsHeaders } from '../_shared/cors.ts'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const allowedAlerts = new Set(['model_probability_threshold', 'final_likely_fake', 'low_trust_score', 'suspicious_review_burst'])

interface AlertReview {
  id: string; product_id: string; title: string; model_prediction: string; model_probability: number
  final_label: string | null; explanation_summary: string | null
  detected_signals: Array<{ name: string; severity: string; evidence: string; contribution?: number }>
  groq_explanation: { explanationSummary?: string } | null
  products: { name: string; trust_score: number; seller_id: string | null; seller_display_name: string | null }
  profiles: { credibility_score: number } | null
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const internalSecret = Deno.env.get('ALERT_INTERNAL_SECRET')
  if (!serviceKey || !internalSecret) return json({ error: 'Alert service is not configured' }, 503)
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey)
  let authorized = request.headers.get('x-reviewguard-internal') === internalSecret
  if (!authorized) {
    const authorization = request.headers.get('Authorization')
    if (authorization) {
      const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } } })
      const { data: { user } } = await caller.auth.getUser()
      if (user) {
        const { data: profile } = await admin.from('profiles').select('role,account_status').eq('id', user.id).single()
        authorized = profile?.role === 'admin' && !['suspended', 'disabled'].includes(profile.account_status)
      }
    }
  }
  if (!authorized) return json({ error: 'Forbidden' }, 403)
  const body = await request.json().catch(() => null)
  if (typeof body?.reviewId !== 'string' || !uuid.test(body.reviewId) || typeof body?.alertType !== 'string' || !allowedAlerts.has(body.alertType)) return json({ error: 'Invalid payload' }, 400)
  const { data: reviewData, error: reviewError } = await admin.from('reviews')
    .select('id,product_id,title,model_prediction,model_probability,final_label,explanation_summary,detected_signals,groq_explanation,products(name,trust_score,seller_id,seller_display_name),profiles!reviews_user_id_fkey(credibility_score)')
    .eq('id', body.reviewId).single()
  if (reviewError || !reviewData) return json({ error: 'Review not found' }, 404)
  const review = reviewData as unknown as AlertReview
  if (review.model_probability < 61 && review.final_label !== 'likely_fake' && review.products.trust_score >= 40 && body.alertType !== 'suspicious_review_burst') return json({ error: 'Alert condition is no longer true' }, 409)

  const recipient = Deno.env.get('ADMIN_ALERT_EMAIL') || ''
  const mode = Deno.env.get('EMAIL_DELIVERY_MODE') === 'production' ? 'production' : 'mock'
  const since = new Date(Date.now() - 3_600_000).toISOString()
  const { count: duplicateCount } = await admin.from('email_alerts').select('id', { count: 'exact', head: true })
    .eq('review_id', review.id).eq('alert_type', body.alertType).gte('created_at', since).in('delivery_status', ['sent', 'mocked'])
  if ((duplicateCount || 0) > 0) {
    const { data: suppressed } = await admin.from('email_alerts').insert({
      review_id: review.id, product_id: review.product_id, recipient_email: recipient || 'mock-admin@example.invalid',
      alert_type: body.alertType, delivery_status: 'suppressed', error_message: 'Duplicate alert suppressed within one hour.',
    }).select('id').single()
    return json({ delivery_status: 'suppressed', log_id: suppressed?.id || null })
  }

  const investigationUrl = `${(Deno.env.get('APP_URL') || '').replace(/\/$/, '')}/admin/reviews/${encodeURIComponent(review.id)}`
  const signals = Array.isArray(review.detected_signals) ? review.detected_signals.slice(0, 8) : []
  const signalHtml = signals.length ? `<ul style="padding-left:20px">${signals.map(signal => `<li style="margin:8px 0"><b>${escapeHtml(signal.name)}</b> (${escapeHtml(signal.severity)}): ${escapeHtml(signal.evidence)}</li>`).join('')}</ul>` : '<p>No rule crossed its display threshold.</p>'
  const explanation = review.groq_explanation?.explanationSummary || review.explanation_summary || 'Plain-language explanation unavailable; inspect the deterministic signals.'
  const html = `<div style="background:#f4f8f7;padding:32px;font-family:Arial,sans-serif;color:#17343b"><div style="max-width:680px;margin:auto;background:white;border:1px solid #dce8e5;border-radius:16px;overflow:hidden"><div style="background:#0f766e;color:white;padding:24px 30px"><h1 style="margin:0;font-size:24px">ReviewGuard AI</h1><p style="margin:8px 0 0">Suspicious-review administrator alert</p></div><div style="padding:28px 30px"><p><b>Trigger:</b> ${escapeHtml(body.alertType.replaceAll('_', ' '))}</p><table style="width:100%;border-collapse:collapse"><tr><td style="padding:8px 0"><b>Product</b></td><td>${escapeHtml(review.products.name)}</td></tr><tr><td style="padding:8px 0"><b>Seller</b></td><td>${escapeHtml(review.products.seller_display_name || 'Unassigned')}</td></tr><tr><td style="padding:8px 0"><b>Review ID</b></td><td>${escapeHtml(review.id)}</td></tr><tr><td style="padding:8px 0"><b>System prediction</b></td><td>${escapeHtml(review.model_prediction)}</td></tr><tr><td style="padding:8px 0"><b>Model probability</b></td><td>${escapeHtml(review.model_probability)}%</td></tr><tr><td style="padding:8px 0"><b>Reviewer credibility</b></td><td>${escapeHtml(review.profiles?.credibility_score ?? 50)}/100</td></tr><tr><td style="padding:8px 0"><b>Product trust</b></td><td>${escapeHtml(review.products.trust_score)}/100</td></tr></table><h3>Deterministic signals</h3>${signalHtml}<h3>Groq explanation</h3><p style="line-height:1.6">${escapeHtml(explanation)}</p><a href="${escapeHtml(investigationUrl)}" style="display:inline-block;background:#0f766e;color:white;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Open administrator investigation</a><p style="color:#70817f;font-size:12px;margin-top:24px">This classification is a risk assessment based on measurable signals. It supports moderation and is not definitive proof of fraud.</p></div></div></div>`

  let deliveryStatus = mode === 'mock' ? 'mocked' : 'sent'
  let messageId: string | null = null
  let errorMessage: string | null = mode === 'mock' ? 'Development mock mode: no email was sent.' : null
  if (mode === 'production') {
    try {
      const apiKey = Deno.env.get('RESEND_API_KEY')
      const from = Deno.env.get('RESEND_FROM_EMAIL')
      if (!apiKey || !from || !recipient) throw new Error('Production email secrets are not fully configured')
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 12_000)
      let response: Response
      try {
        response = await fetch('https://api.resend.com/emails', {
          method: 'POST', signal: controller.signal,
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to: [recipient], subject: `ReviewGuard alert: ${review.products.name}`, html }),
        })
      } finally { clearTimeout(timer) }
      const output = await response.json().catch(() => null)
      if (!response.ok || typeof output?.id !== 'string') throw new Error(typeof output?.message === 'string' ? output.message : 'Resend rejected the request')
      messageId = output.id
    } catch (error) {
      deliveryStatus = 'failed'
      errorMessage = error instanceof DOMException && error.name === 'AbortError' ? 'Resend request timed out.' : error instanceof Error ? error.message.slice(0, 500) : 'Delivery failed'
    }
  }
  const { data: log, error: logError } = await admin.from('email_alerts').insert({
    review_id: review.id, product_id: review.product_id, recipient_email: recipient || 'mock-admin@example.invalid',
    alert_type: body.alertType, delivery_status: deliveryStatus, resend_message_id: messageId, error_message: errorMessage,
  }).select('id').single()
  if (review.products.seller_id) await admin.from('notifications').insert({
    user_id: review.products.seller_id, type: 'review_risk', title: 'Suspicious review detected',
    message: `A review on ${review.products.name} received ${review.model_probability}% model risk.`, action_url: '/seller/analytics',
  })
  if (logError) return json({ error: 'Alert handled but delivery result could not be stored.', delivery_status: deliveryStatus }, 500)
  return json({ delivery_status: deliveryStatus, resend_message_id: messageId, log_id: log.id })
})
