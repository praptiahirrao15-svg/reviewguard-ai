import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SimilarityEvidence, type SimilarityEvidenceRow } from './AdminInvestigationPage'

const review = { id: '10000000-0000-4000-8000-000000000001', product_id: 'product-a', user_id: 'user-a' }

describe('administrator similarity evidence', () => {
  it('shows a valid empty state', () => {
    render(<SimilarityEvidence review={review} matches={[]}/>)
    expect(screen.getByText('No suspicious similarity matches were found.')).toBeInTheDocument()
  })

  it('shows percentage, context, reviewer relationship, and bounded evidence', () => {
    const match: SimilarityEvidenceRow = {
      id: 'match-1', source_review_id: review.id, matched_review_id: 'review-b', similarity_score: 91,
      match_type: 'cross_product_duplicate', matching_evidence: { matchingPhraseCount: 2, tokenOverlap: 88, sameProduct: false, sameReviewer: true, sharedPhrases: ['battery lasted ten'] },
      matched_review: { id: 'review-b', title: 'Related wording', product_id: 'product-b', user_id: review.user_id, created_at: '2026-08-06T00:00:00Z' },
    }
    render(<SimilarityEvidence review={review} matches={[match]}/>)
    expect(screen.getByText(/91%/)).toHaveTextContent('Cross-product')
    expect(screen.getByText(/91%/)).toHaveTextContent('Same reviewer')
    expect(screen.getByText(/battery lasted ten/)).toBeInTheDocument()
  })
})
