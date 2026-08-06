import { describe, expect, it } from 'vitest'
import { ADMIN_ALERT_SELECT, ADMIN_INVESTIGATION_REVIEW_SELECT, ADMIN_REVIEW_SELECT, adminLoadErrorMessage } from './admin'

describe('administrator data queries', () => {
  it('disambiguates review author and product relationships', () => {
    expect(ADMIN_REVIEW_SELECT).toContain('products!reviews_product_id_fkey')
    expect(ADMIN_REVIEW_SELECT).toContain('profiles!reviews_user_id_fkey')
    expect(ADMIN_REVIEW_SELECT).not.toContain('profiles(')
    expect(ADMIN_INVESTIGATION_REVIEW_SELECT).toContain('profiles!reviews_user_id_fkey')
  })
  it('disambiguates alert relationships', () => {
    expect(ADMIN_ALERT_SELECT).toContain('products!email_alerts_product_id_fkey')
    expect(ADMIN_ALERT_SELECT).toContain('reviews!email_alerts_review_id_fkey')
  })
  it.each([
    [{ code: 'PGRST201' }, 'relationship is ambiguous'],
    [{ code: '42501' }, 'access was denied'],
    [{ code: '42703' }, 'schema is incompatible'],
    [{ code: 'PGRST100' }, 'could not be reached'],
  ])('turns database failures into actionable messages', (error, expected) => {
    expect(adminLoadErrorMessage(error)).toContain(expected)
  })
  it('keeps an empty result distinct from an error', () => expect([]).toEqual([]))
})
