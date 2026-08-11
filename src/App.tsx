import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Toaster } from 'sonner'
import { Layout } from './components/layout/Layout'
import { ErrorBoundary } from './components/common/ErrorBoundary'
import { AuthProvider } from './features/auth/AuthContext'
import AdminProductsPage from './pages/AdminProductsPage'
import AdminInvestigationPage from './pages/AdminInvestigationPage'
import AdminClassificationSettingsPage from './pages/AdminClassificationSettingsPage'
import { AdminAnalytics, AdminEmailAlerts, AdminOverview, AdminReviews } from './pages/AdminPages'
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from './pages/AuthPages'
import DashboardPage from './pages/DashboardPage'
import LandingPage from './pages/LandingPage'
import NotFoundPage from './pages/NotFoundPage'
import ProductDetailPage from './pages/ProductDetailPage'
import ProductsPage from './pages/ProductsPage'
import ProfilePage from './pages/ProfilePage'
import { AnalysisPage, MyReviewsPage, SubmitReviewPage } from './pages/ReviewPages'
import SellerAlertsPage from './pages/seller/SellerAlertsPage'
import SellerAnalyticsPage from './pages/seller/SellerAnalyticsPage'
import SellerDashboardPage from './pages/seller/SellerDashboardPage'
import SellerProductEditorPage from './pages/seller/SellerProductEditorPage'
import SellerProductsPage from './pages/seller/SellerProductsPage'
import { AdminRoute, CustomerRoute, GuestRoute, ProtectedRoute, SellerRoute } from './routes/guards'

const protectedPage = (node: React.ReactNode) => <ProtectedRoute>{node}</ProtectedRoute>
const adminPage = (node: React.ReactNode) => <AdminRoute>{node}</AdminRoute>
const sellerPage = (node: React.ReactNode) => <SellerRoute>{node}</SellerRoute>
const customerPage = (node: React.ReactNode) => <CustomerRoute>{node}</CustomerRoute>
const guestPage = (node: React.ReactNode) => <GuestRoute>{node}</GuestRoute>

export default function App() {
  return <ErrorBoundary><BrowserRouter><AuthProvider><Routes><Route element={<Layout/>}>
    <Route index element={<LandingPage/>}/>
    <Route path="login" element={guestPage(<LoginPage/>)}/>
    <Route path="register" element={guestPage(<RegisterPage/>)}/>
    <Route path="forgot-password" element={guestPage(<ForgotPasswordPage/>)}/>
    <Route path="reset-password" element={<ResetPasswordPage/>}/>
    <Route path="products" element={<ProductsPage/>}/>
    <Route path="products/:id" element={<ProductDetailPage/>}/>
    <Route path="submit-review/:productId" element={customerPage(<SubmitReviewPage/>)}/>
    <Route path="analysis/:reviewId" element={customerPage(<AnalysisPage/>)}/>
    <Route path="my-reviews" element={customerPage(<MyReviewsPage/>)}/>
    <Route path="dashboard" element={customerPage(<DashboardPage/>)}/>
    <Route path="profile" element={protectedPage(<ProfilePage/>)}/>
    <Route path="seller" element={sellerPage(<SellerDashboardPage/>)}/>
    <Route path="seller/products" element={sellerPage(<SellerProductsPage/>)}/>
    <Route path="seller/products/new" element={sellerPage(<SellerProductEditorPage/>)}/>
    <Route path="seller/products/:id/edit" element={sellerPage(<SellerProductEditorPage/>)}/>
    <Route path="seller/analytics" element={sellerPage(<SellerAnalyticsPage/>)}/>
    <Route path="seller/alerts" element={sellerPage(<SellerAlertsPage/>)}/>
    <Route path="admin" element={adminPage(<AdminOverview/>)}/>
    <Route path="admin/products" element={adminPage(<AdminProductsPage/>)}/>
    <Route path="admin/reviews" element={adminPage(<AdminReviews/>)}/>
    <Route path="admin/reviews/:reviewId" element={adminPage(<AdminInvestigationPage/>)}/>
    <Route path="admin/analytics" element={adminPage(<AdminAnalytics/>)}/>
    <Route path="admin/email-alerts" element={adminPage(<AdminEmailAlerts/>)}/>
    <Route path="admin/settings/classification" element={adminPage(<AdminClassificationSettingsPage/>)}/>
    <Route path="*" element={<NotFoundPage/>}/>
  </Route></Routes><Toaster richColors/></AuthProvider></BrowserRouter></ErrorBoundary>
}
