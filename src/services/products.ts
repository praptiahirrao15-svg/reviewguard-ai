import { supabase } from '../lib/supabase'
import type { Product, Review, TrustHistory } from '../types'
export async function getProducts(){const{data,error}=await supabase.from('products').select('*').eq('is_active',true).order('trust_score',{ascending:false});if(error)throw error;return(data||[])as Product[]}
export async function getProduct(id:string){const{data,error}=await supabase.from('products').select('*').eq('id',id).single();if(error)throw error;return data as Product}
export async function getProductReviews(id:string,admin=false){let query=supabase.from('reviews').select('*,profiles!reviews_user_id_fkey(full_name)').eq('product_id',id).order('created_at',{ascending:false});if(!admin)query=query.eq('moderation_status','approved');const{data,error}=await query;if(error)throw error;return(data||[])as Review[]}
export async function getTrustHistory(productId:string){const{data,error}=await supabase.from('trust_score_history').select('*').eq('product_id',productId).order('calculated_at',{ascending:false}).limit(1);if(error)throw error;return(data?.[0]||null)as TrustHistory|null}
