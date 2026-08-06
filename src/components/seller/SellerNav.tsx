import { NavLink } from 'react-router-dom'

export function SellerNav() {
  return <nav className="admin-nav" aria-label="Seller navigation">
    <NavLink end to="/seller">Overview</NavLink>
    <NavLink to="/seller/products">Products</NavLink>
    <NavLink to="/seller/analytics">Analytics</NavLink>
    <NavLink to="/seller/alerts">Alerts</NavLink>
  </nav>
}
