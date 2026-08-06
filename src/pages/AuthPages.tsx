import { useState } from 'react'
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
      <p>New here? <Link to="/register">Create an account</Link></p>
    </form>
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
