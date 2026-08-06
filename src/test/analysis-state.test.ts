import { describe, expect, it } from 'vitest'
import { explanationFailureUpdate } from '../../supabase/functions/_shared/analysis-state.ts'

describe('Groq failure persistence', () => {
  it('completes deterministic analysis without overwriting its prediction fields', () => {
    const update = explanationFailureUpdate('Provider unavailable')
    expect(update).toMatchObject({ explanation_status: 'failed', analysis_status: 'completed', analysis_error: null })
    expect(update).not.toHaveProperty('model_prediction')
    expect(update).not.toHaveProperty('model_probability')
    expect(update).not.toHaveProperty('model_confidence')
  })
})
