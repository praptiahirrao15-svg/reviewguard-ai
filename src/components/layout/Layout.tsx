import { Menu, ShieldCheck, X } from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../../features/auth/AuthContext'

export function Layout() {
  const [open, setOpen] = useState(false)
  const { user, profile, signOut } = useAuth()
  const navigate = useNavigate()
  const customer = [['/products', 'Products'], ['/dashboard', 'Dashboard'], ['/my-reviews', 'My Reviews'], ['/profile', 'Profile']]
  const seller = [['/seller', 'Seller Dashboard'], ['/seller/products', 'Products'], ['/seller/analytics', 'Analytics'], ['/seller/alerts', 'Alerts'], ['/profile', 'Profile']]
  const admin = [['/products', 'Products'], ['/admin', 'Admin Dashboard'], ['/admin/reviews', 'Review Moderation'], ['/admin/products', 'Product Management']]
  const links = !user ? [['/products', 'Products']] : profile?.role === 'admin' ? admin : profile?.role === 'seller' ? seller : customer

  return <>
    <header>
      <Link className="brand" to="/"><span><ShieldCheck/></span>ReviewGuard <b>AI</b></Link>
      <button className="menu" onClick={() => setOpen(!open)} aria-label="Toggle navigation">{open ? <X/> : <Menu/>}</button>
      <nav className={open ? 'open' : ''}>
        {links.map(([to, label]) => <NavLink key={to} to={to} onClick={() => setOpen(false)}>{label}</NavLink>)}
        {user
          ? <button className="linkbtn" onClick={async () => { await signOut(); navigate('/') }}>Log out</button>
          : <><NavLink to="/login">Log in</NavLink><Link className="button small" to="/register">Get started</Link></>}
      </nav>
    </header>
    <main><Outlet/></main>
    <footer><div className="brand"><ShieldCheck/>ReviewGuard AI</div><p>AI-assisted review risk assessment for more transparent commerce.</p><small>Results indicate risk, not definitive proof of fraud.</small></footer>
  </>
}
