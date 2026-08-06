import {z} from 'zod'
export const reviewSchema=z.object({rating:z.number().int().min(1).max(5),title:z.string().trim().min(5,'Use at least 5 characters').max(100),review_text:z.string().trim().min(30,'Please share at least 30 characters').max(3000,'Reviews are limited to 3,000 characters')})
export type ReviewFormData=z.infer<typeof reviewSchema>
