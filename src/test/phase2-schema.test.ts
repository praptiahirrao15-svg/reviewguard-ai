import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/202608060002_similarity_and_anomaly_detection.sql', 'utf8')
const analysis = readFileSync('supabase/functions/analyze-review/index.ts', 'utf8')

describe('Phase 2 schema and workflow boundaries', () => {
  it('uses indexed, bounded database candidate retrieval', () => {
    expect(migration).toContain('gin_trgm_ops')
    expect(migration).toContain('get_review_similarity_candidates')
    expect(migration).toContain('limit least(greatest(candidate_limit,1),200)')
  })

  it('prevents self matches and duplicate unordered pairs', () => {
    expect(migration).toContain('source_review_id<>matched_review_id')
    expect(migration).toContain('source_review_id<matched_review_id')
    expect(migration).toContain('unique(source_review_id,matched_review_id)')
  })

  it('defines customer, seller, and administrator scoped reads without browser writes', () => {
    expect(migration).toContain('public.is_admin()')
    expect(migration).toContain('r.user_id=auth.uid()')
    expect(migration).toContain('public.owns_product(r.product_id)')
    expect(migration).not.toMatch(/create policy .* for (insert|update|delete)/i)
    expect(migration).toContain("auth.role()<>'service_role'")
  })

  it('keeps Groq downstream and explanation-only', () => {
    expect(analysis.indexOf('calculateReviewRisk(features')).toBeLessThan(analysis.indexOf('await requestGroqExplanation(review'))
    expect(analysis).toContain('The fixed prediction, probability, and confidence below are authoritative.')
    expect(analysis).not.toMatch(/classification\s*=\s*await requestGroqExplanation/)
  })
})
