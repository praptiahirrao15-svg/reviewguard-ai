export function explanationFailureUpdate(message: string) {
  return {
    explanation_status: 'failed' as const,
    groq_explanation: null,
    explanation_summary: message.slice(0, 1000),
    analysis_status: 'completed' as const,
    analysis_error: null,
  }
}
