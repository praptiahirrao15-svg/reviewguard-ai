import { beforeEach, describe, expect, it, vi } from 'vitest'

const insert = vi.fn()
vi.mock('../lib/supabase', () => ({ supabase: { from: () => ({ insert }) } }))

import { createReview } from './reviews'

describe('createReview payload', () => {
  beforeEach(() => insert.mockReset())

  it('submits an integer rating', async () => {
    const single = vi.fn().mockResolvedValue({ data: { id: 'review-id' }, error: null })
    const select = vi.fn(() => ({ single }))
    insert.mockReturnValue({ select })
    await createReview('product-id', 'user-id', 'purchase-id', {
      rating: 4,
      title: 'Useful device',
      review_text: 'I used this every morning for two weeks and it remained reliable.',
    })
    expect(insert.mock.calls[0][0].rating).toBe(4)
    expect(Number.isInteger(insert.mock.calls[0][0].rating)).toBe(true)
  })

  it('rejects a string rating before calling Supabase', async () => {
    await expect(createReview('product-id', 'user-id', null, {
      rating: '4',
      title: 'Useful device',
      review_text: 'I used this every morning for two weeks and it remained reliable.',
    } as never)).rejects.toThrow()
    expect(insert).not.toHaveBeenCalled()
  })
})
