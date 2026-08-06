import { z } from 'npm:zod@4.0.14'

const risk = z.enum(['low', 'medium', 'high'])
export const explanationSchema = z.object({
  explanationSummary: z.string().min(10).max(1000),
  conciseReasons: z.array(z.string().min(1).max(300)).max(8),
  customerFriendlyExplanation: z.string().min(10).max(1500),
  administratorInvestigationSummary: z.string().min(10).max(1500),
  highlightedPhrases: z.array(z.object({
    phrase: z.string().min(1).max(120), reason: z.string().min(1).max(400), risk,
  }).strict()).max(12),
  limitations: z.string().min(10).max(700),
}).strict()
export type GroqExplanation = z.infer<typeof explanationSchema>
export const parseExplanation = (value: unknown) => explanationSchema.safeParse(value)
