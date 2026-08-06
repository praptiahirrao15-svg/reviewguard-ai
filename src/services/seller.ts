import { supabase } from '../lib/supabase'
import type { Notification, Product, Review, ReviewAnomalySnapshot, TrustHistory } from '../types'

export interface SellerProductInput {
  name: string
  brand: string
  category: string
  description: string
  image_url: string
  price: number
}

export async function getSellerProducts(sellerId: string) {
  const { data, error } = await supabase.from('products').select('*').eq('seller_id', sellerId).order('created_at', { ascending: false })
  if (error) throw error
  return (data || []) as Product[]
}

export async function getSellerReviews(sellerId: string) {
  const { data, error } = await supabase.from('reviews')
    .select('*,products!inner(*),review_feature_analysis(reviewer_credibility_score)')
    .eq('products.seller_id', sellerId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []) as Review[]
}

export async function getSellerTrustHistory(sellerId: string) {
  const { data, error } = await supabase.from('trust_score_history')
    .select('*,products!inner(id,name,seller_id)')
    .eq('products.seller_id', sellerId)
    .order('calculated_at', { ascending: true })
    .limit(200)
  if (error) throw error
  return (data || []) as TrustHistory[]
}

export async function getSellerAnomalies(sellerId: string) {
  const { data, error } = await supabase.from('review_anomaly_snapshots')
    .select('*,reviews!inner(id,product_id,products!inner(id,name,seller_id))')
    .eq('reviews.products.seller_id', sellerId)
    .order('updated_at', { ascending: false })
    .limit(200)
  if (error) throw error
  return (data || []) as unknown as ReviewAnomalySnapshot[]
}

export async function getSellerNotifications(sellerId: string) {
  const { data, error } = await supabase.from('notifications').select('*').eq('user_id', sellerId).order('created_at', { ascending: false }).limit(100)
  if (error) throw error
  return (data || []) as Notification[]
}

export async function createSellerProduct(sellerId: string, input: SellerProductInput) {
  const slugBase = input.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'product'
  const payload = { ...input, seller_id: sellerId, slug: `${slugBase}-${crypto.randomUUID().slice(0, 8)}`, is_active: true }
  const { data, error } = await supabase.from('products').insert(payload).select('*').single()
  if (error) throw error
  return data as Product
}

export async function updateSellerProduct(productId: string, input: SellerProductInput) {
  const { data, error } = await supabase.from('products').update(input).eq('id', productId).select('*').single()
  if (error) throw error
  return data as Product
}

export async function setSellerProductActive(productId: string, isActive: boolean) {
  const { error } = await supabase.from('products').update({ is_active: isActive }).eq('id', productId)
  if (error) throw error
}

export async function markNotificationRead(notificationId: string) {
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', notificationId)
  if (error) throw error
}
