export const ADMIN_REVIEW_SELECT =
  '*,products!reviews_product_id_fkey(*),profiles!reviews_user_id_fkey(full_name,email,credibility_score)'

export const ADMIN_INVESTIGATION_REVIEW_SELECT =
  '*,products!reviews_product_id_fkey(*),profiles!reviews_user_id_fkey(full_name,email,credibility_score,created_at,account_status)'

export const ADMIN_ALERT_SELECT =
  '*,products!email_alerts_product_id_fkey(name),reviews!email_alerts_review_id_fkey(title)'

interface PostgrestLikeError { code?: string; message?: string }

export function adminLoadErrorMessage(error: unknown, subject: 'analytics' | 'reviews' | 'investigation' = 'analytics') {
  const queryError = (error || {}) as PostgrestLikeError
  const prefix = subject === 'reviews' ? 'Reviews could not be loaded.'
    : subject === 'investigation' ? 'Investigation evidence could not be loaded.'
      : 'Administrator analytics could not be loaded.'
  if (queryError.code === 'PGRST201') return `${prefix} A database relationship is ambiguous.`
  if (queryError.code === '42501' || /permission denied|row-level security/i.test(queryError.message || '')) return `${prefix} Administrator access was denied.`
  if (queryError.code === '42703' || /column .* does not exist/i.test(queryError.message || '')) return `${prefix} The database schema is incompatible with this page.`
  if (queryError.code === 'PGRST100' || /failed to fetch|network/i.test(queryError.message || '')) return `${prefix} The data service could not be reached.`
  return prefix
}
