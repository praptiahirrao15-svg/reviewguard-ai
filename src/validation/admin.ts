import { z } from 'zod'
import type { Label } from '../types'

export const adminDecisionSchema = z.object({
  finalDecision: z.enum(['genuine', 'suspicious', 'likely_fake', 'under_review']),
  overrideReason: z.string().trim().max(500),
  notes: z.string().trim().max(1000),
  usedForTraining: z.boolean(),
  hideReview: z.boolean(),
  modelPrediction: z.enum(['genuine', 'suspicious', 'likely_fake']),
}).superRefine((value, context) => {
  if (value.finalDecision !== value.modelPrediction && value.overrideReason.length < 8) {
    context.addIssue({ code: 'custom', path: ['overrideReason'], message: 'Explain an override in at least 8 characters.' })
  }
})
export type AdminDecisionForm = z.infer<typeof adminDecisionSchema>

export const classificationSettingsSchema = z.object({
  genuineMaxProbability: z.number().int().min(0).max(98),
  suspiciousMaxProbability: z.number().int().min(1).max(99),
  ruleWeightsJson: z.string().min(2),
}).superRefine((value, context) => {
  if (value.genuineMaxProbability >= value.suspiciousMaxProbability) context.addIssue({ code: 'custom', path: ['suspiciousMaxProbability'], message: 'Suspicious maximum must be greater than the genuine maximum.' })
  try {
    const weights = JSON.parse(value.ruleWeightsJson) as Record<string, unknown>
    const values = Object.values(weights)
    if (values.length !== 18 || values.some(weight => typeof weight !== 'number' || weight < 0) || values.reduce<number>((sum, weight) => sum + Number(weight), 0) !== 100) {
      context.addIssue({ code: 'custom', path: ['ruleWeightsJson'], message: 'Provide all 18 non-negative weights totalling 100.' })
    }
  } catch { context.addIssue({ code: 'custom', path: ['ruleWeightsJson'], message: 'Weights must be valid JSON.' }) }
})
export type ClassificationSettingsForm = z.infer<typeof classificationSettingsSchema>

export const isOverride = (modelPrediction: Label, finalDecision: AdminDecisionForm['finalDecision']) => modelPrediction !== finalDecision
