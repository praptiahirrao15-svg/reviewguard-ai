import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PurchaseStatus, RatingInput } from './ReviewFormFields'

function RatingHarness({ submit }: { submit: (rating: number | undefined) => void }) {
  const [rating, setRating] = useState<number>()
  return <form onSubmit={event => { event.preventDefault(); submit(rating) }}>
    <RatingInput value={rating} onChange={setRating}/>
    <button>Submit</button>
  </form>
}

describe('review form fields', () => {
  it('stores rating 4 as numeric 4', () => {
    const submit = vi.fn()
    render(<RatingHarness submit={submit}/>)
    fireEvent.click(screen.getByLabelText('4'))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(submit).toHaveBeenCalledWith(4)
    expect(typeof submit.mock.calls[0][0]).toBe('number')
  })

  it.each([1, 2, 3, 4, 5])('stores clicked rating %i as a number', rating => {
    const submit = vi.fn()
    render(<RatingHarness submit={submit}/>)
    fireEvent.click(screen.getByLabelText(String(rating)))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(submit).toHaveBeenCalledWith(rating)
  })

  it('renders matching and unmatched purchase status', () => {
    const { rerender } = render(<PurchaseStatus purchaseId="purchase-id"/>)
    expect(screen.getByText('Verified purchase')).toBeInTheDocument()
    rerender(<PurchaseStatus purchaseId={null}/>)
    expect(screen.getByText('Purchase not verified')).toBeInTheDocument()
  })
})
