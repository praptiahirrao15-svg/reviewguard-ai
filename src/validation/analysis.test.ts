import { describe, expect, it } from 'vitest'
import { explanationSchema } from './analysis'

describe('Groq explanation output validation', () => {
  const valid = {
    explanationSummary: 'The fixed system result is supported by several measurable warning signals.',
    conciseReasons: ['Repeated wording was measured.'],
    customerFriendlyExplanation: 'The system found repeated language, but this remains a risk assessment.',
    administratorInvestigationSummary: 'Compare the duplicate text and recent review timing before deciding.',
    highlightedPhrases: [{ phrase: 'best ever', reason: 'Promotional wording matched a deterministic phrase rule.', risk: 'medium' as const }],
    limitations: 'Automated signals cannot determine a reviewer’s intent or prove fraudulent activity.',
  }
  it('accepts a valid explanation-only response', () => expect(explanationSchema.safeParse(valid).success).toBe(true))
  it('rejects malformed provider output', () => expect(explanationSchema.safeParse({ ...valid, highlightedPhrases: [{ phrase: '', risk: 'certain' }] }).success).toBe(false))
  it('rejects any attempt by Groq to return a label or probability', () => expect(explanationSchema.safeParse({ ...valid, label: 'likely_fake', fakeProbability: 99 }).success).toBe(false))
})
