import { Archive, Eye, Pencil, Plus, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '../../components/common/Badge'
import { SellerNav } from '../../components/seller/SellerNav'
import { useAuth } from '../../features/auth/AuthContext'
import { money } from '../../lib/utils'
import { getSellerProducts, setSellerProductActive } from '../../services/seller'
import type { Product } from '../../types'

export default function SellerProductsPage() {
  const { user } = useAuth()
  const [products, setProducts] = useState<Product[]>([])
  const [pending, setPending] = useState<Product | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  async function load() {
    if (!user) return
    try { setProducts(await getSellerProducts(user.id)); setError('') }
    catch { setError('Your products could not be loaded.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [user])

  async function toggle(product: Product) {
    try {
      await setSellerProductActive(product.id, !product.is_active)
      setPending(null)
      toast.success(product.is_active ? 'Product archived.' : 'Product restored.')
      await load()
    } catch { setError('The product status could not be changed.') }
  }

  return <section className="page">
    <div className="dashboard-welcome"><div><p className="eyebrow">Seller catalogue</p><h1>Your products</h1><p>Create, update, archive, and inspect only your own products.</p></div><Link className="button" to="/seller/products/new"><Plus/>Add product</Link></div>
    <SellerNav/>
    {error && <div className="error">{error}</div>}
    {loading ? <div className="center"><div className="loader"/></div> : products.length ? <div className="table-wrap"><table><thead><tr><th>Product</th><th>Price</th><th>Reviews</th><th>Trust</th><th>Status</th><th>Actions</th></tr></thead><tbody>{products.map(product => <tr key={product.id}><td><b>{product.name}</b><small>{product.brand} · {product.category || 'Uncategorised'}</small></td><td>{money(product.price)}</td><td>{product.total_reviews}</td><td>{product.trust_score} · {product.trust_level}</td><td><Badge value={product.is_active ? 'approved' : 'rejected'}/></td><td><div className="table-actions"><Link to={`/products/${product.id}`}><Eye/>View</Link><Link to={`/seller/products/${product.id}/edit`}><Pencil/>Edit</Link><button onClick={() => product.is_active ? setPending(product) : void toggle(product)}>{product.is_active ? <Archive/> : <RotateCcw/>}{product.is_active ? 'Archive' : 'Restore'}</button></div></td></tr>)}</tbody></table></div> : <div className="panel empty"><Archive/><h2>No seller products yet</h2><p>Add your first product to begin monitoring review risk and trust.</p><Link className="button" to="/seller/products/new">Add product</Link></div>}
    {pending && <div className="dialog-backdrop" role="presentation"><div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="archive-title"><Archive/><h2 id="archive-title">Archive {pending.name}?</h2><p>The product will leave the public catalogue. Its reviews and trust history remain stored.</p><div className="actions"><button className="button secondary" onClick={() => setPending(null)}>Cancel</button><button className="button danger" onClick={() => void toggle(pending)}>Archive product</button></div></div></div>}
  </section>
}
