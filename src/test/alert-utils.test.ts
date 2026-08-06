import { describe, expect, it } from 'vitest'
import { escapeHtml, reviewAlertType } from '../../supabase/functions/_shared/alert-utils.ts'

describe('review alerts', () => {
  it('triggers at the Phase 1 probability threshold', () => {
    expect(reviewAlertType({ modelProbability: 61, trustScore: 80 })).toBe('model_probability_threshold')
    expect(reviewAlertType({ modelProbability: 60, trustScore: 80 })).toBeNull()
  })
  it('also triggers for final likely-fake, low trust, and suspicious bursts', () => {
    expect(reviewAlertType({ modelProbability: 10, finalLabel: 'likely_fake', trustScore: 80 })).toBe('final_likely_fake')
    expect(reviewAlertType({ modelProbability: 10, trustScore: 39 })).toBe('low_trust_score')
    expect(reviewAlertType({ modelProbability: 10, trustScore: 80, recentRiskCount: 3 })).toBe('suspicious_review_burst')
  })
  it('escapes untrusted database content before HTML email rendering', () => expect(escapeHtml('<img src=x onerror="bad">')).toBe('&lt;img src=x onerror=&quot;bad&quot;&gt;'))
})
