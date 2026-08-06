import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, Image, Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { z } from 'zod'
import { SellerNav } from '../../components/seller/SellerNav'
import { useAuth } from '../../features/auth/AuthContext'
import { createSellerProduct, getSellerProducts, updateSellerProduct, type SellerProductInput } from '../../services/seller'

const productSchema = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters.').max(120),
  brand: z.string().trim().min(2, 'Enter the product brand.').max(80),
  category: z.string().trim().min(2, 'Enter a category.').max(80),
  description: z.string().trim().min(20, 'Describe the product in at least 20 characters.').max(3000),
  image_url: z.string().trim().url('Enter a valid HTTPS image URL.').refine(value => value.startsWith('https://'), 'Use an HTTPS image URL.'),
  price: z.number().min(0, 'Price cannot be negative.').max(10000000),
})

export default function SellerProductEditorPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [loadError, setLoadError] = useState('')
  const [preview, setPreview] = useState('')
  const { register, handleSubmit, reset, watch, formState: { errors, isSubmitting } } = useForm<SellerProductInput>({
    resolver: zodResolver(productSchema), defaultValues: { name: '', brand: '', category: '', description: '', image_url: '', price: 0 },
  })
  const imageUrl = watch('image_url')
  useEffect(() => setPreview(imageUrl), [imageUrl])

  useEffect(() => {
    if (!id || !user) return
    getSellerProducts(user.id).then(products => {
      const product = products.find(item => item.id === id)
      if (!product) throw new Error('not found')
      reset({ name: product.name, brand: product.brand, category: product.category || '', description: product.description, image_url: product.image_url, price: product.price })
    }).catch(() => setLoadError('This product does not exist or does not belong to your seller account.'))
  }, [id, reset, user])

  async function save(values: SellerProductInput) {
    if (!user) return
    setLoadError('')
    try {
      if (id) await updateSellerProduct(id, values)
      else await createSellerProduct(user.id, values)
      toast.success(id ? 'Product updated.' : 'Product created.')
      navigate('/seller/products')
    } catch (error) {
      const message = error instanceof Error && error.message.includes('duplicate') ? 'A product with this generated slug already exists. Please retry.' : 'The product could not be saved. Check the values and try again.'
      setLoadError(message)
    }
  }

  return <section className="page">
    <Link className="back" to="/seller/products"><ArrowLeft/>Back to products</Link>
    <div className="page-title"><p className="eyebrow">Seller catalogue</p><h1>{id ? 'Edit product' : 'Add a product'}</h1><p>Trust, ratings, counts, and model results are protected and cannot be edited here.</p></div>
    <SellerNav/>
    {loadError && <div className="error" role="alert">{loadError}</div>}
    <form className="panel product-editor" onSubmit={handleSubmit(save)}>
      <div className="editor-grid">
        <Field label="Product name" error={errors.name?.message}><input {...register('name')}/></Field>
        <Field label="Brand" error={errors.brand?.message}><input {...register('brand')}/></Field>
        <Field label="Category" error={errors.category?.message}><input {...register('category')}/></Field>
        <Field label="Price" error={errors.price?.message}><input type="number" min="0" step="0.01" {...register('price', { valueAsNumber: true })}/></Field>
        <Field wide label="Image URL" error={errors.image_url?.message}><input type="url" placeholder="https://example.com/product.jpg" {...register('image_url')}/></Field>
        <Field wide label="Description" error={errors.description?.message}><textarea rows={6} {...register('description')}/></Field>
      </div>
      {preview ? <div className="image-preview"><img src={preview} alt="Product preview" onError={() => setPreview('')}/><span>Image preview</span></div> : <div className="image-preview empty-preview"><Image/><span>Provide an HTTPS image URL to preview it.</span></div>}
      <button className="button" disabled={isSubmitting || Boolean(id && loadError)}><Save/>{isSubmitting ? 'Saving…' : id ? 'Save changes' : 'Create product'}</button>
    </form>
  </section>
}

function Field({ label, error, wide, children }: { label: string; error?: string; wide?: boolean; children: React.ReactNode }) {
  return <label className={wide ? 'wide' : ''}>{label}{children}{error && <span className="field-error">{error}</span>}</label>
}
