import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/202608060002_similarity_and_anomaly_detection.sql', 'utf8')
const mlMigration = readFileSync('supabase/migrations/202608090001_add_review_ml_analysis_contract.sql', 'utf8')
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

  it('adds nullable ML-specific review fields with probability and confidence bounds', () => {
    expect(mlMigration).toContain('alter table public.reviews')
    expect(mlMigration).toContain('add column if not exists ml_model_prediction')
    expect(mlMigration).toContain("check (ml_model_prediction in ('genuine', 'suspicious', 'likely_fake'))")
    expect(mlMigration).toContain('add column if not exists ml_model_probability')
    expect(mlMigration).toContain('check (ml_model_probability between 0 and 1)')
    expect(mlMigration).toContain('add column if not exists ml_model_confidence')
    expect(mlMigration).toContain('check (ml_model_confidence between 0 and 1)')
    expect(mlMigration).toContain('add column if not exists ml_model_version text')
    expect(mlMigration).not.toContain('ml_model_prediction text not null')
    expect(mlMigration).not.toContain('ml_model_probability numeric(5,2) not null')
    expect(mlMigration).not.toContain('ml_model_confidence numeric(5,2) not null')
  })

  it('keeps deterministic prediction fields intact while adding the new ML contract', () => {
    expect(mlMigration).not.toContain('drop column model_prediction')
    expect(mlMigration).not.toContain('drop column model_probability')
    expect(mlMigration).not.toContain('drop column model_confidence')
    expect(mlMigration).not.toContain('drop column classifier_model_version')
    expect(mlMigration).not.toContain('rename column model_prediction')
  })

  it('keeps Groq explanation separate from ML fields', () => {
    expect(analysis.indexOf('calculateReviewRisk(features')).toBeLessThan(analysis.indexOf('await requestGroqExplanation(review'))
    expect(analysis).toContain('The fixed prediction, probability, and confidence below are authoritative.')
    expect(analysis).not.toMatch(/classification\s*=\s*await requestGroqExplanation/)
    expect(analysis).not.toMatch(/ml_model_(prediction|probability|confidence|version)/)
  })

  it('preserves the earlier Phase 1 and Phase 2 M1 review contract', () => {
    expect(analysis).toContain('model_prediction')
    expect(analysis).toContain('model_probability')
    expect(analysis).toContain('model_confidence')
    expect(analysis).toContain('classifier_model_version')
  })
})
