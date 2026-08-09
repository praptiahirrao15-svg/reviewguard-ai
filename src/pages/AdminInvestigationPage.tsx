import { zodResolver } from '@hookform/resolvers/zod'
import { AlertTriangle, ArrowLeft, Ban, Calculator, CheckCircle2, RefreshCw, ShieldAlert, UserRoundX } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { AdminNav } from '../components/admin/AdminNav'
import { Badge, ClassificationBadge } from '../components/common/Badge'
import { ScoreRing } from '../components/common/ScoreRing'
import { supabase } from '../lib/supabase'
import { date } from '../lib/utils'
import { analyzeReview } from '../services/reviews'
import { ADMIN_INVESTIGATION_REVIEW_SELECT } from '../services/admin'
import type { ModerationLog, Review, TrustHistory } from '../types'
import { adminDecisionSchema, type AdminDecisionForm } from '../validation/admin'

interface FeatureRow {
  detected_rules: Array<{ name: string; measuredValue: number; threshold: number; severity: string; evidence: string; riskContribution: number }>
  extracted_features: { featureContributions?: Array<{ key: string; score: number; weight: number; contribution: number }>; maximumSimilarity?: number; productReviewsLastHour?: number; productReviewsLastDay?: number }
}
interface DecisionRow { id: string; original_prediction: string; original_probability: number; final_decision: string; override_reason: string | null; notes: string | null; model_version: string | null; used_for_training: boolean; retraining_status: string; created_at: string }
export interface SimilarityEvidenceRow {
  id: string; source_review_id: string; matched_review_id: string; similarity_score: number; match_type: string
  matching_evidence: { matchingPhraseCount?: number; tokenOverlap?: number; trigramSimilarity?: number; sameProduct?: boolean; sameReviewer?: boolean; sharedPhrases?: string[] }
  source_review?: { id: string; title: string; product_id: string; user_id: string; created_at: string }
  matched_review?: { id: string; title: string; product_id: string; user_id: string; created_at: string }
}
interface AnomalyRow {
  reviewer_reviews_last_hour: number; reviewer_reviews_last_day: number; reviewer_extreme_rating_ratio: number
  reviewer_unverified_ratio: number; reviewer_cross_product_duplicate_count: number; product_reviews_last_hour: number
  product_reviews_last_day: number; product_recent_five_star_ratio: number; product_recent_one_star_ratio: number
  product_verified_ratio: number; product_rating_shift: number; maximum_similarity_score: number; anomaly_score: number
  anomaly_signals: { newAccountReviewerConcentration?: number; suspiciousReviewConcentration?: number; likelyFakeReviewConcentration?: number }
}
interface GroqAdminExplanation { administratorInvestigationSummary?: string; explanationSummary?: string; limitations?: string }

export default function AdminInvestigationPage() {
  const { reviewId } = useParams()
  const [review, setReview] = useState<Review | null>(null)
  const [features, setFeatures] = useState<FeatureRow | null>(null)
  const [decisions, setDecisions] = useState<DecisionRow[]>([])
  const [logs, setLogs] = useState<ModerationLog[]>([])
  const [history, setHistory] = useState<TrustHistory[]>([])
  const [similar, setSimilar] = useState<SimilarityEvidenceRow[]>([])
  const [anomaly, setAnomaly] = useState<AnomalyRow | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [accountAction, setAccountAction] = useState<'warned' | 'suspended' | null>(null)
  const [actionReason, setActionReason] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const { register, handleSubmit, reset, watch, formState: { errors, isSubmitting } } = useForm<AdminDecisionForm>({
    resolver: zodResolver(adminDecisionSchema),
    defaultValues: { finalDecision: 'under_review', modelPrediction: 'genuine', overrideReason: '', notes: '', usedForTraining: true, hideReview: false },
  })

  async function load() {
    if (!reviewId) return
    setLoading(true)
    const reviewResult = await supabase.from('reviews').select(ADMIN_INVESTIGATION_REVIEW_SELECT).eq('id', reviewId).single()
    if (reviewResult.error || !reviewResult.data) { setError('The review could not be loaded.'); setLoading(false); return }
    const item = reviewResult.data as Review
    const [featureResult, decisionResult, logResult, historyResult, similarResult, anomalyResult] = await Promise.all([
      supabase.from('review_feature_analysis').select('*').eq('review_id', reviewId).maybeSingle(),
      supabase.from('admin_decisions').select('*').eq('review_id', reviewId).order('created_at', { ascending: false }),
      supabase.from('moderation_logs').select('*').eq('review_id', reviewId).order('created_at', { ascending: false }),
      supabase.from('trust_score_history').select('*').eq('product_id', item.product_id).order('calculated_at', { ascending: false }).limit(20),
      supabase.from('review_similarity_matches').select('id,source_review_id,matched_review_id,similarity_score,match_type,matching_evidence,source_review:reviews!review_similarity_matches_source_review_id_fkey(id,title,product_id,user_id,created_at),matched_review:reviews!review_similarity_matches_matched_review_id_fkey(id,title,product_id,user_id,created_at)').or(`source_review_id.eq.${reviewId},matched_review_id.eq.${reviewId}`).order('similarity_score', { ascending: false }).limit(10),
      supabase.from('review_anomaly_snapshots').select('*').eq('review_id', reviewId).maybeSingle(),
    ])
    setReview(item)
    setFeatures(featureResult.data as FeatureRow | null)
    setDecisions((decisionResult.data || []) as DecisionRow[])
    setLogs((logResult.data || []) as ModerationLog[])
    setHistory((historyResult.data || []) as TrustHistory[])
    setSimilar((similarResult.data || []) as unknown as SimilarityEvidenceRow[])
    setAnomaly(anomalyResult.data as AnomalyRow | null)
    const prediction = item.model_prediction || item.ai_label || 'genuine'
    reset({ finalDecision: item.final_label || 'under_review', modelPrediction: prediction, overrideReason: item.final_label && item.final_label !== prediction ? '' : '', notes: '', usedForTraining: true, hideReview: item.moderation_status === 'rejected' })
    setError(featureResult.error || decisionResult.error || logResult.error || historyResult.error || similarResult.error || anomalyResult.error ? 'Some investigation evidence could not be loaded.' : '')
    setLoading(false)
  }
  useEffect(() => { void load() }, [reviewId])

  async function submitDecision(values: AdminDecisionForm) {
    if (!reviewId) return
    const { error: rpcError } = await supabase.rpc('record_admin_decision', {
      target_review_id: reviewId, target_decision: values.finalDecision,
      decision_override_reason: values.overrideReason || null, decision_notes: values.notes || null,
      target_used_for_training: values.usedForTraining, hide_review: values.hideReview,
    })
    if (rpcError) { setError(rpcError.message); return }
    if (values.finalDecision === 'likely_fake') {
      const { error: alertError } = await supabase.functions.invoke('send-review-alert', { body: { reviewId, alertType: 'final_likely_fake' } })
      if (alertError) toast.warning('Decision saved, but the alert attempt could not be started.')
    }
    toast.success('Administrator decision recorded and trust recalculated.')
    await load()
  }

  async function applyAccountAction() {
    if (!review || !accountAction || actionReason.trim().length < 5) return
    setActionBusy(true)
    const { error: rpcError } = await supabase.rpc('admin_set_account_status', { target_user_id: review.user_id, target_status: accountAction, action_reason: actionReason.trim() })
    if (rpcError) setError(rpcError.message)
    else { toast.success(`Account marked ${accountAction}.`); setAccountAction(null); setActionReason(''); await load() }
    setActionBusy(false)
  }

  async function recalculate() {
    if (!review) return
    const { error: rpcError } = await supabase.rpc('recalculate_product_trust', { target_product_id: review.product_id })
    if (rpcError) setError(rpcError.message); else { toast.success('Product trust recalculated.'); await load() }
  }
  async function rerun() { if (!reviewId) return; try { await analyzeReview(reviewId); toast.success('Deterministic analysis rerun.'); await load() } catch { setError('Analysis could not be rerun.') } }

  const trustDelta = useMemo(() => history.length >= 2 ? Math.round((history[0].trust_score - history[1].trust_score) * 100) / 100 : null, [history])
  if (loading) return <section className="page center"><div className="loader"/><p>Loading investigation evidence…</p></section>
  if (!review) return <section className="page empty"><AlertTriangle/><h1>Review unavailable</h1><p>{error}</p></section>
  const prediction = review.model_prediction || review.ai_label
  const explanation = (review.groq_explanation && typeof review.groq_explanation === 'object' ? review.groq_explanation : {}) as GroqAdminExplanation
  const accountAgeDays = review.profiles?.created_at ? Math.max(0, Math.floor((Date.now() - new Date(review.profiles.created_at).getTime()) / 86_400_000)) : null
  const contributions = features?.extracted_features.featureContributions || []

  return <section className="page">
    <Link className="back" to="/admin/reviews"><ArrowLeft/>Back to review queue</Link>
    <div className="page-title"><p className="eyebrow">Administrator investigation</p><h1>{review.title}</h1><p>Original model evidence and human decisions are stored separately for audit and future retraining.</p></div>
    <AdminNav/>{error && <div className="error">{error}</div>}
    <div className="investigation-grid">
      <article className="panel investigation-main"><h2>Review and product</h2><p className="review-copy">{review.review_text}</p><div className="metric-inline"><span>Rating <b>{review.rating}/5</b></span><span>Purchase <b>{review.is_verified_purchase ? 'Verified' : 'Unverified'}</b></span><span>Product <b>{review.products?.name}</b></span><span>Moderation <Badge value={review.moderation_status}/></span></div></article>
      <article className="panel"><h2>Reviewer context</h2><dl className="detail-list"><div><dt>Name</dt><dd>{review.profiles?.full_name}</dd></div><div><dt>Credibility</dt><dd>{review.profiles?.credibility_score ?? 50}/100</dd></div><div><dt>Account age</dt><dd>{accountAgeDays == null ? '—' : `${accountAgeDays} days`}</dd></div><div><dt>Status</dt><dd><Badge value={(review.profiles as { account_status?: string })?.account_status}/></dd></div></dl><div className="table-actions"><button onClick={() => setAccountAction('warned')}><ShieldAlert/>Warn user</button><button onClick={() => setAccountAction('suspended')}><UserRoundX/>Suspend user</button></div></article>
    </div>
    <div className="admin-grid">
      <article className="panel"><p className="eyebrow">System prediction</p><h2>Deterministic result</h2><div className="prediction-row"><ClassificationBadge label={prediction}/><strong>{review.model_probability ?? review.fake_probability ?? '—'}% probability</strong><span>{review.model_confidence ?? review.confidence_score ?? '—'}% confidence</span></div><p>Risk level: <b>{(review.model_probability ?? 0) >= 70 ? 'High' : (review.model_probability ?? 0) >= 40 ? 'Medium' : 'Low'}</b></p><small>{review.classifier_model_version} · {review.prediction_created_at ? date(review.prediction_created_at) : '—'}</small></article>
      <article className="panel"><p className="eyebrow">Trust impact</p><div className="trust-impact"><ScoreRing score={review.products?.trust_score || 0} size="md"/><div><h2>{review.products?.trust_level}</h2><p>{trustDelta == null ? 'First recorded score' : `${trustDelta >= 0 ? '+' : ''}${trustDelta} since prior recalculation`}</p><button className="button secondary" onClick={() => void recalculate()}><Calculator/>Recalculate</button></div></div>{history[0] && <TrustComponents history={history[0]}/>}</article>
    </div>
    <article className="panel"><h2>Feature contributions</h2><div className="contribution-grid">{contributions.map(item => <div key={item.key}><span>{item.key.replace(/([A-Z])/g, ' $1')}</span><b>{item.contribution} points</b><small>Score {item.score} · Weight {item.weight}</small></div>)}</div>{!contributions.length && <p>No deterministic feature row is available.</p>}</article>
    <div className="admin-grid">
      <article className="panel"><h2>Detected rules and evidence</h2>{features?.detected_rules.map(rule => <div className="signal" key={rule.name}><AlertTriangle/><div><Badge value={rule.severity}/><h3>{rule.name}</h3><p>Measured {rule.measuredValue}; threshold {rule.threshold}; contribution {rule.riskContribution}</p><blockquote>{rule.evidence}</blockquote></div></div>)}{!features?.detected_rules.length && <div className="clean"><CheckCircle2/><p>No deterministic rule crossed its threshold.</p></div>}</article>
      <article className="panel"><h2>Groq explanation</h2><p>{explanation.administratorInvestigationSummary || explanation.explanationSummary || review.explanation_summary || 'Explanation unavailable.'}</p>{explanation.limitations && <div className="notice">{explanation.limitations}</div>}<h3>Product anomaly evidence</h3><p>{anomaly?.product_reviews_last_hour ?? features?.extracted_features.productReviewsLastHour ?? 0} reviews in the last hour; {anomaly?.product_reviews_last_day ?? features?.extracted_features.productReviewsLastDay ?? 0} in the last day; maximum wording similarity {anomaly?.maximum_similarity_score ?? features?.extracted_features.maximumSimilarity ?? 0}%.</p><button className="button secondary" onClick={() => void rerun()}><RefreshCw/>Rerun analysis</button></article>
    </div>
    <SimilarityEvidence review={review} matches={similar}/>
    <article className="panel"><h2>Reviewer and product anomaly snapshot</h2>{anomaly ? <div className="component-grid"><span>Reviewer activity <b>{anomaly.reviewer_reviews_last_hour}/hour · {anomaly.reviewer_reviews_last_day}/day</b></span><span>Extreme ratings <b>{anomaly.reviewer_extreme_rating_ratio}%</b></span><span>Unverified reviewer history <b>{anomaly.reviewer_unverified_ratio}%</b></span><span>Cross-product duplicates <b>{anomaly.reviewer_cross_product_duplicate_count}</b></span><span>Recent rating shift <b>{anomaly.product_rating_shift >= 0 ? '+' : ''}{anomaly.product_rating_shift}</b></span><span>Product verified ratio <b>{anomaly.product_verified_ratio}%</b></span><span>New-account concentration <b>{anomaly.anomaly_signals.newAccountReviewerConcentration ?? 0}%</b></span><span>Anomaly score <b>{anomaly.anomaly_score}/100</b></span></div> : <p>No anomaly snapshot is available.</p>}</article>
    <form className="panel decision-form" onSubmit={handleSubmit(submitDecision)}><p className="eyebrow">Closed-loop feedback</p><h2>Record final administrator decision</h2><div className="editor-grid"><label>Final decision<select {...register('finalDecision')}><option value="genuine">Approve as Genuine</option><option value="suspicious">Mark Suspicious</option><option value="likely_fake">Mark Likely Fake</option><option value="under_review">Keep Under Review</option></select></label><label>Original prediction<input readOnly value={watch('modelPrediction').replaceAll('_', ' ')}/><input type="hidden" {...register('modelPrediction')}/></label><label className="wide">Override reason<textarea rows={3} {...register('overrideReason')} placeholder="Required only when the final decision differs from the system prediction."/>{errors.overrideReason && <span className="field-error">{errors.overrideReason.message}</span>}</label><label className="wide">Investigation notes<textarea rows={4} {...register('notes')}/></label></div><div className="checkbox-row"><label><input type="checkbox" {...register('usedForTraining')}/>Use this decision for future training data</label><label><input type="checkbox" {...register('hideReview')}/>Hide this review by marking it rejected</label></div><button className="button" disabled={isSubmitting}>{isSubmitting ? 'Saving decision…' : 'Save final decision'}</button></form>
    <div className="admin-grid"><article className="panel"><h2>Decision history</h2>{decisions.map(item => <div className="decision-entry" key={item.id}><Badge value={item.final_decision}/><span><b>{item.original_prediction} at {item.original_probability}%</b><small>{item.override_reason || 'Prediction confirmed'} · {date(item.created_at)}</small></span><Badge value={item.retraining_status}/></div>)}{!decisions.length && <p>No final decision has been recorded.</p>}</article><article className="panel"><h2>Moderation history</h2>{logs.map(item => <div className="decision-entry" key={item.id}><Badge value={item.new_status}/><span><b>{item.previous_status} → {item.new_status}</b><small>{item.notes || 'No notes'} · {date(item.created_at)}</small></span></div>)}{!logs.length && <p>No moderation change has been recorded.</p>}</article></div>
    {accountAction && <div className="dialog-backdrop" role="presentation"><div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="account-action-title"><Ban/><h2 id="account-action-title">Mark account {accountAction}?</h2><p>This action is audited and recalculates reviewer credibility and affected product trust scores.</p><label>Required reason<textarea rows={4} value={actionReason} onChange={event => setActionReason(event.target.value)}/></label><div className="actions"><button className="button secondary" onClick={() => { setAccountAction(null); setActionReason('') }}>Cancel</button><button className="button danger" disabled={actionBusy || actionReason.trim().length < 5} onClick={() => void applyAccountAction()}>{actionBusy ? 'Applying…' : 'Apply account action'}</button></div></div></div>}
  </section>
}

export function SimilarityEvidence({ review, matches }: { review: Pick<Review, 'id' | 'product_id' | 'user_id'>; matches: SimilarityEvidenceRow[] }) {
  return <article className="panel"><h2>Top similar reviews</h2>{matches.map(match => {
    const item = match.source_review_id === review.id ? match.matched_review : match.source_review
    return <div className="similar-review" key={match.id}><span><b>{item?.title || 'Related review'}</b><small>{match.matching_evidence.matchingPhraseCount ?? 0} matching phrases · token overlap {match.matching_evidence.tokenOverlap ?? 0}% · {match.matching_evidence.sharedPhrases?.join(', ') || 'No phrase excerpt stored'}</small></span><div><Badge value={match.match_type}/><small>{match.similarity_score}% · {item?.product_id === review.product_id ? 'Same product' : 'Cross-product'} · {item?.user_id === review.user_id ? 'Same reviewer' : 'Different reviewer'}</small></div></div>
  })}{!matches.length && <p>No suspicious similarity matches were found.</p>}</article>
}

function TrustComponents({ history }: { history: TrustHistory }) {
  return <div className="component-grid"><span>Verified <b>{history.verified_purchase_score ?? history.verified_purchase_component}%</b></span><span>Genuine <b>{history.genuine_review_score ?? history.authenticity_component}%</b></span><span>Consistency <b>{history.rating_consistency_component}%</b></span><span>Reviewer <b>{history.reviewer_credibility_component ?? 50}%</b></span><span>Quality <b>{history.review_quality_component ?? 50}%</b></span><span>Seller <b>{history.seller_reliability_component ?? 50}%</b></span></div>
}
