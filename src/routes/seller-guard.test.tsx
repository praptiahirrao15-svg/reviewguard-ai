import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'
import { AdminRoute, CustomerRoute, SellerRoute } from './guards'

const state = vi.hoisted(() => ({ role: 'seller' as 'customer' | 'seller' | 'admin' }))
vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'signed-in-user' }, profile: { role: state.role }, loading: false }),
}))

function SellerRoutes() {
  return <MemoryRouter initialEntries={['/seller']}><Routes>
    <Route path="/seller" element={<SellerRoute><div>Seller workspace</div></SellerRoute>}/>
    <Route path="/dashboard" element={<div>Customer dashboard</div>}/>
    <Route path="/admin" element={<div>Admin dashboard</div>}/>
  </Routes></MemoryRouter>
}

it('allows a seller to open seller routes', () => {
  state.role = 'seller'
  render(<SellerRoutes/>)
  expect(screen.getByText('Seller workspace')).toBeInTheDocument()
})

it('blocks customers from seller routes', () => {
  state.role = 'customer'
  render(<SellerRoutes/>)
  expect(screen.getByText('Customer dashboard')).toBeInTheDocument()
  expect(screen.queryByText('Seller workspace')).not.toBeInTheDocument()
})

it('blocks sellers from administrator routes', () => {
  state.role = 'seller'
  render(<MemoryRouter initialEntries={['/admin']}><Routes>
    <Route path="/admin" element={<AdminRoute><div>Administrator data</div></AdminRoute>}/>
    <Route path="/seller" element={<div>Seller dashboard</div>}/>
  </Routes></MemoryRouter>)
  expect(screen.getByText('Seller dashboard')).toBeInTheDocument()
  expect(screen.queryByText('Administrator data')).not.toBeInTheDocument()
})

it('blocks sellers from customer-only review routes', () => {
  state.role = 'seller'
  render(<MemoryRouter initialEntries={['/submit-review/product']}><Routes>
    <Route path="/submit-review/:id" element={<CustomerRoute><div>Customer review form</div></CustomerRoute>}/>
    <Route path="/seller" element={<div>Seller dashboard</div>}/>
  </Routes></MemoryRouter>)
  expect(screen.getByText('Seller dashboard')).toBeInTheDocument()
  expect(screen.queryByText('Customer review form')).not.toBeInTheDocument()
})
