import { Archive } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AdminNav } from '../components/admin/AdminNav'
import { Badge } from '../components/common/Badge'
import { supabase } from '../lib/supabase'
import { money } from '../lib/utils'
import type { Product } from '../types'

const empty = { name: '', brand: '', category: '', description: '', image_url: '', price: '0' }
export default function AdminProductsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [form, setForm] = useState(empty)
  const [editing, setEditing] = useState<Product | null>(null)
  const [deactivating, setDeactivating] = useState<Product | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function load() { const { data, error: queryError } = await supabase.from('products').select('*').order('name'); if (queryError) setError('Products could not be loaded.'); else setProducts((data || []) as Product[]) }
  useEffect(() => { void load() }, [])
  function edit(product: Product) { setEditing(product); setForm({ name: product.name, brand: product.brand, category: product.category || '', description: product.description, image_url: product.image_url, price: String(product.price) }); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  async function save(event: React.FormEvent) {
    event.preventDefault(); setSaving(true); setError('')
    const payload = { name: form.name.trim(), brand: form.brand.trim(), category: form.category.trim(), description: form.description.trim(), image_url: form.image_url.trim(), price: Number(form.price), slug: editing?.slug || `${form.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${Date.now().toString().slice(-5)}` }
    const query = editing ? supabase.from('products').update(payload).eq('id', editing.id) : supabase.from('products').insert(payload)
    const { error: saveError } = await query
    if (saveError) setError(saveError.message); else { setForm(empty); setEditing(null); await load() }
    setSaving(false)
  }
  async function toggle(product: Product) { const { error: updateError } = await supabase.from('products').update({ is_active: !product.is_active }).eq('id', product.id); setDeactivating(null); if (updateError) setError(updateError.message); else await load() }
  async function recalc(id: string) { const { error: rpcError } = await supabase.rpc('recalculate_product_trust', { target_product_id: id }); if (rpcError) setError(rpcError.message); else await load() }
  return <section className="page"><div className="page-title"><p className="eyebrow">Catalogue operations</p><h1>Product management</h1></div><AdminNav/><form className="panel product-editor" onSubmit={save}><div className="section-head"><div><h2>{editing ? 'Edit product' : 'Add product'}</h2><p>{editing ? 'Update the selected catalogue record.' : 'Create a new active catalogue product.'}</p></div>{editing && <button type="button" className="button secondary" onClick={() => { setEditing(null); setForm(empty) }}>Cancel</button>}</div><div className="editor-grid"><label>Name<input required minLength={2} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}/></label><label>Brand<input required value={form.brand} onChange={event => setForm({ ...form, brand: event.target.value })}/></label><label>Category<input required value={form.category} onChange={event => setForm({ ...form, category: event.target.value })}/></label><label>Price<input required type="number" min="0" step="0.01" value={form.price} onChange={event => setForm({ ...form, price: event.target.value })}/></label><label className="wide">Image URL<input required type="url" value={form.image_url} onChange={event => setForm({ ...form, image_url: event.target.value })}/></label><label className="wide">Description<textarea required minLength={20} rows={3} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })}/></label></div>{error && <div className="error">{error}</div>}<button className="button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Add product'}</button></form><div className="table-wrap"><table><thead><tr><th>Product</th><th>Price</th><th>Reviews</th><th>Trust</th><th>Status</th><th>Actions</th></tr></thead><tbody>{products.map(product => <tr key={product.id}><td><b>{product.name}</b><small>{product.brand}</small></td><td>{money(product.price)}</td><td>{product.total_reviews}</td><td>{product.trust_score} · {product.trust_level}</td><td><Badge value={product.is_active ? 'approved' : 'rejected'}/></td><td><div className="table-actions"><button onClick={() => edit(product)}>Edit</button><button onClick={() => product.is_active ? setDeactivating(product) : void toggle(product)}>{product.is_active ? 'Deactivate' : 'Activate'}</button><button onClick={() => void recalc(product.id)}>Recalculate trust</button></div></td></tr>)}</tbody></table></div>{deactivating && <div className="dialog-backdrop" role="presentation"><div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="deactivate-title"><Archive/><h2 id="deactivate-title">Deactivate {deactivating.name}?</h2><p>The product leaves the public catalogue, while reviews and trust history remain available to administrators.</p><div className="actions"><button className="button secondary" onClick={() => setDeactivating(null)}>Cancel</button><button className="button danger" onClick={() => void toggle(deactivating)}>Deactivate</button></div></div></div>}</section>
}
