import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ProductCard } from './ProductCard'
import { products } from '../../data/demo'

it('renders product, seller, rating/review, and trust facts', () => {
  const product = { ...products[0], seller_display_name: 'Northstar Store' }
  render(<MemoryRouter><ProductCard product={product}/></MemoryRouter>)
  expect(screen.getByText(product.name)).toBeInTheDocument()
  expect(screen.getByText('Sold by Northstar Store')).toBeInTheDocument()
  expect(screen.getByText(`(${product.total_reviews})`)).toBeInTheDocument()
  expect(screen.getByLabelText(/Trust score 87/)).toBeInTheDocument()
})
