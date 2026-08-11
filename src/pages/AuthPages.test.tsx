import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ForgotPasswordPage, LoginPage, ResetPasswordPage } from './AuthPages'

const auth = vi.hoisted(() => ({
  resetPasswordForEmail: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth },
}))

function renderPage(page: React.ReactNode) {
  return render(<MemoryRouter>{page}</MemoryRouter>)
}

describe('mandatory password recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState({}, '', '/')
    auth.resetPasswordForEmail.mockResolvedValue({ error: null })
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'recovery-user' } } }, error: null })
    auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } })
    auth.updateUser.mockResolvedValue({ error: null })
    auth.signOut.mockResolvedValue({ error: null })
  })

  afterEach(() => cleanup())

  it('links from login and requests a reset without disclosing account existence', async () => {
    const login = renderPage(<LoginPage/>)
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute('href', '/forgot-password')
    login.unmount()

    renderPage(<ForgotPasswordPage/>)
    await userEvent.type(screen.getByLabelText('Email'), 'person@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))

    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('person@example.com', {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    expect(await screen.findByRole('status')).toHaveTextContent('If an account exists for that email')
  })

  it('rejects an invalid or expired recovery session', async () => {
    window.history.replaceState({}, '', '/reset-password?error_code=otp_expired')
    renderPage(<ResetPasswordPage/>)
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid or expired')
    expect(auth.updateUser).not.toHaveBeenCalled()
  })

  it('rejects mismatched passwords before updating the user', async () => {
    renderPage(<ResetPasswordPage/>)
    await userEvent.type(await screen.findByLabelText('New password'), 'Password1')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'Password2')
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match')
    expect(auth.updateUser).not.toHaveBeenCalled()
  })

  it('shows a safe error when Supabase rejects the password update', async () => {
    auth.updateUser.mockResolvedValue({ error: { message: 'sensitive provider detail' } })
    renderPage(<ResetPasswordPage/>)
    await userEvent.type(await screen.findByLabelText('New password'), 'Password1')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'Password1')
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('recovery link may be invalid or expired')
    expect(screen.queryByText('sensitive provider detail')).not.toBeInTheDocument()
  })

  it('updates the password, clears the recovery session, and returns to login', async () => {
    renderPage(<ResetPasswordPage/>)
    await userEvent.type(await screen.findByLabelText('New password'), 'Password1')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'Password1')
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }))

    await waitFor(() => expect(auth.updateUser).toHaveBeenCalledWith({ password: 'Password1' }))
    expect(auth.signOut).toHaveBeenCalled()
    expect(await screen.findByRole('status')).toHaveTextContent('updated successfully')
    expect(screen.getByRole('link', { name: 'Sign in with your new password' })).toHaveAttribute('href', '/login')
  })
})
