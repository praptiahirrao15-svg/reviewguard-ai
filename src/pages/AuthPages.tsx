import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ShieldCheck, Store, UserRound } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import type { Role } from '../types'

const friendly = (message: string) => message.toLowerCase().includes('rate limit')
  ? 'Too many authentication emails were requested. Wait before trying again or configure custom SMTP in Supabase.'
  : message
const homeForRole = (role?: Role) => role === 'admin' ? '/admin' : role === 'seller' ? '/seller' : '/dashboard'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!isSupabaseConfigured) return setError('Connect Supabase in .env to enable sign in.')
    setBusy(true)
    setError('')
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (authError) {
      setError(friendly(authError.message))
      setBusy(false)
      return
    }
    const { data: profile } = await supabase.from('profiles').select('role,account_status').eq('id', data.user.id).single()
    if (profile?.account_status === 'suspended' || profile?.account_status === 'disabled') {
      await supabase.auth.signOut()
      setError('This account is not currently permitted to sign in. Contact an administrator.')
      setBusy(false)
      return
    }
    const requested = (location.state as { from?: { pathname: string } })?.from?.pathname
    navigate(requested || homeForRole(profile?.role as Role), { replace: true })
  }

  return <AuthShell title="Welcome back" sub="Sign in to manage reviews and trust insights.">
    <form onSubmit={submit} className="form">
      <label>Email<input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)}/></label>
      <label>Password<input type="password" autoComplete="current-password" required minLength={8} value={password} onChange={event => setPassword(event.target.value)}/></label>
      {error && <div className="error" role="alert">{error}</div>}
      <button className="button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <p><Link to="/forgot-password">Forgot password?</Link></p>
      <p>New here? <Link to="/register">Create an account</Link></p>
    </form>
  </AuthShell>
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!isSupabaseConfigured) return setError('Password recovery is temporarily unavailable.')
    setBusy(true)
    setError('')
    setMessage('')
    const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: new URL('/reset-password', window.location.origin).toString(),
    })
    if (recoveryError) setError('Unable to send a recovery email. Please try again later.')
    else setMessage('If an account exists for that email, a password reset link has been sent.')
    setBusy(false)
  }

  return <AuthShell title="Reset your password" sub="Request a secure password reset link.">
    <form onSubmit={submit} className="form">
      <label>Email<input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)}/></label>
      {error && <div className="error" role="alert">{error}</div>}
      {message && <div className="notice" role="status">{message}</div>}
      <button className="button" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      <p><Link to="/login">Back to sign in</Link></p>
    </form>
  </AuthShell>
}

export function ResetPasswordPage() {
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [state, setState] = useState<'checking' | 'ready' | 'invalid' | 'complete'>('checking')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    const urlParameters = new URLSearchParams([
      window.location.search.replace(/^\?/, ''),
      window.location.hash.replace(/^#/, ''),
    ].filter(Boolean).join('&'))
    if (urlParameters.has('error') || urlParameters.has('error_code')) {
      setState('invalid')
      return
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (active && event === 'PASSWORD_RECOVERY') setState(session ? 'ready' : 'invalid')
    })
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (active) setState(current => current === 'checking' ? (!sessionError && data.session ? 'ready' : 'invalid') : current)
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    if (!newPassword || !confirmPassword) return setError('Enter and confirm your new password.')
    if (newPassword.length < 8) return setError('Password must be at least 8 characters.')
    if (newPassword !== confirmPassword) return setError('Passwords do not match.')
    setBusy(true)
    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword })
    if (updateError) {
      setError('Unable to update your password. The recovery link may be invalid or expired.')
      setBusy(false)
      return
    }
    await supabase.auth.signOut()
    setNewPassword('')
    setConfirmPassword('')
    setState('complete')
    setBusy(false)
  }

  return <AuthShell title="Choose a new password" sub="Complete your secure password recovery.">
    {state === 'checking' && <div className="notice" role="status">Checking recovery link…</div>}
    {state === 'invalid' && <div className="form"><div className="error" role="alert">This password reset link is invalid or expired.</div><p><Link to="/forgot-password">Request a new reset link</Link></p></div>}
    {state === 'complete' && <div className="form"><div className="notice" role="status">Your password has been updated successfully.</div><p><Link to="/login">Sign in with your new password</Link></p></div>}
    {state === 'ready' && <form onSubmit={submit} className="form">
      <label>New password<input type="password" autoComplete="new-password" required minLength={8} value={newPassword} onChange={event => setNewPassword(event.target.value)}/></label>
      <label>Confirm password<input type="password" autoComplete="new-password" required minLength={8} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)}/></label>
      {error && <div className="error" role="alert">{error}</div>}
      <button className="button" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
    </form>}
  </AuthShell>
}

export function RegisterPage() {
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'customer' as 'customer' | 'seller' })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!isSupabaseConfigured) return setError('Connect Supabase in .env to enable registration.')
    setBusy(true)
    setError('')
    const { data, error: authError } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: { data: { full_name: form.name.trim(), role: form.role } },
    })
    if (authError) setError(friendly(authError.message))
    else setMessage(data.session
      ? `Your ${form.role} account is ready. Sign in to continue.`
      : `Check your email to confirm your ${form.role} account.`)
    setBusy(false)
  }

  return <AuthShell title="Create your account" sub="Choose how you will use ReviewGuard. Administrator accounts are never publicly registered.">
    <form onSubmit={submit} className="form">
      <fieldset className="role-choice">
        <legend>Account type</legend>
        <label><input type="radio" name="role" value="customer" checked={form.role === 'customer'} onChange={() => setForm({ ...form, role: 'customer' })}/><span><UserRound/>Customer<small>Browse products and submit purchased-product reviews.</small></span></label>
        <label><input type="radio" name="role" value="seller" checked={form.role === 'seller'} onChange={() => setForm({ ...form, role: 'seller' })}/><span><Store/>Seller<small>Manage products and monitor their review risk.</small></span></label>
      </fieldset>
      <label>Full name<input required minLength={2} maxLength={100} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}/></label>
      <label>Email<input type="email" autoComplete="email" required value={form.email} onChange={event => setForm({ ...form, email: event.target.value })}/></label>
      <label>Password<input type="password" autoComplete="new-password" required minLength={8} value={form.password} onChange={event => setForm({ ...form, password: event.target.value })}/></label>
      {error && <div className="error" role="alert">{error}</div>}
      {message && <div className="notice">{message}</div>}
      <button className="button" disabled={busy}>{busy ? 'Creating account…' : `Create ${form.role} account`}</button>
      <p>Already registered? <Link to="/login">Sign in</Link></p>
    </form>
  </AuthShell>
}

function AuthShell({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return <section className="auth-page"><div className="auth-card"><Link className="brand" to="/"><ShieldCheck/> ReviewGuard AI</Link><h1>{title}</h1><p>{sub}</p>{children}</div></section>
}
