import { Star } from 'lucide-react'

export function RatingInput({ value, onChange, error }: {
  value: number | undefined
  onChange: (rating: number) => void
  error?: string
}) {
  return <fieldset>
    <legend>Rating</legend>
    <div className="rating-options">
      {[1, 2, 3, 4, 5].map(rating => <label key={rating}>
        <input
          type="radio"
          name="rating"
          value={rating}
          checked={value === rating}
          onChange={() => onChange(rating)}
        />
        <span><Star size={16}/>{rating}</span>
      </label>)}
    </div>
    {error && <small className="field-error">{error}</small>}
  </fieldset>
}

export function PurchaseStatus({ purchaseId }: { purchaseId: string | null }) {
  return <span className={purchaseId ? 'verified' : 'badge amber'}>
    {purchaseId ? 'Verified purchase' : 'Purchase not verified'}
  </span>
}
