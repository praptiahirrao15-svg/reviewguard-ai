import { NavLink } from 'react-router-dom'

export function AdminNav() {
  return <nav className="admin-nav" aria-label="Administrator navigation">
    <NavLink end to="/admin">Overview</NavLink><NavLink to="/admin/products">Products</NavLink>
    <NavLink to="/admin/reviews">Reviews</NavLink><NavLink to="/admin/analytics">Analytics</NavLink>
    <NavLink to="/admin/email-alerts">Email alerts</NavLink><NavLink to="/admin/settings/classification">Classifier settings</NavLink>
  </nav>
}
