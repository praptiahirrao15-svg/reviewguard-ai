import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/AuthContext'
import type { Role } from '../types'

const homeForRole = (role?: Role) => role === 'admin' ? '/admin' : role === 'seller' ? '/seller' : '/dashboard'

function Loading() {
  return <div className="page center"><div className="loader"/><p>Restoring your secure session…</p></div>
}

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Loading/>
  return user ? children : <Navigate to="/login" replace state={{ from: location }}/>
}

function RoleRoute({ children, role }: { children: ReactNode; role: Role }) {
  const { user, profile, loading } = useAuth()
  if (loading) return <Loading/>
  if (!user) return <Navigate to="/login" replace/>
  return profile?.role === role ? children : <Navigate to={homeForRole(profile?.role)} replace/>
}

export function AdminRoute({ children }: { children: ReactNode }) {
  return <RoleRoute role="admin">{children}</RoleRoute>
}

export function SellerRoute({ children }: { children: ReactNode }) {
  return <RoleRoute role="seller">{children}</RoleRoute>
}

export function CustomerRoute({ children }: { children: ReactNode }) {
  return <RoleRoute role="customer">{children}</RoleRoute>
}

export function GuestRoute({ children }: { children: ReactNode }) {
  const { user, profile, loading } = useAuth()
  if (loading) return <Loading/>
  return user ? <Navigate to={homeForRole(profile?.role)} replace/> : children
}
