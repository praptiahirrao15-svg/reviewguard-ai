import { describe, expect, it } from 'vitest'
import { adminDecisionSchema, classificationSettingsSchema } from './admin'

describe('administrator feedback validation', () => {
  const decision = { finalDecision: 'genuine' as const, modelPrediction: 'genuine' as const, overrideReason: '', notes: '', usedForTraining: true, hideReview: false }
  it('accepts a confirming decision without an override reason', () => expect(adminDecisionSchema.safeParse(decision).success).toBe(true))
  it('requires a reason when the final decision differs from the model', () => {
    expect(adminDecisionSchema.safeParse({ ...decision, finalDecision: 'likely_fake' }).success).toBe(false)
    expect(adminDecisionSchema.safeParse({ ...decision, finalDecision: 'likely_fake', overrideReason: 'Duplicate evidence was disproved.' }).success).toBe(true)
  })
  it('validates ordered thresholds and all weights totalling 100', () => {
    const weights = Object.fromEntries(Array.from({ length: 18 }, (_, index) => [`rule${index}`, index === 0 ? 15 : 5]))
    expect(classificationSettingsSchema.safeParse({ genuineMaxProbability: 30, suspiciousMaxProbability: 60, ruleWeightsJson: JSON.stringify(weights) }).success).toBe(true)
    expect(classificationSettingsSchema.safeParse({ genuineMaxProbability: 70, suspiciousMaxProbability: 60, ruleWeightsJson: '{}' }).success).toBe(false)
  })
})
