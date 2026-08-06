import { createClient, type User } from '@supabase/supabase-js'

type TestRole = 'customer' | 'seller' | 'admin'

type TestAccount = {
  email: string
  password: string
  role: TestRole
  fullName: string
}

function required(name: string) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing required environment variable: ${name}`)
  return value
}

const supabaseUrl = required('SUPABASE_URL')
const serviceRoleKey = required('SUPABASE_SERVICE_ROLE_KEY')

const accounts: TestAccount[] = [
  {
    email: required('TEST_CUSTOMER_EMAIL').toLowerCase(),
    password: required('TEST_CUSTOMER_PASSWORD'),
    role: 'customer',
    fullName: 'Phase One Test Customer',
  },
  {
    email: required('TEST_SELLER_EMAIL').toLowerCase(),
    password: required('TEST_SELLER_PASSWORD'),
    role: 'seller',
    fullName: 'Phase One Test Seller',
  },
  {
    email: required('TEST_ADMIN_EMAIL').toLowerCase(),
    password: required('TEST_ADMIN_PASSWORD'),
    role: 'admin',
    fullName: 'Phase One Test Administrator',
  },
]

if (new Set(accounts.map(({ email }) => email)).size !== accounts.length) {
  throw new Error('Each test account must use a different email address.')
}

for (const account of accounts) {
  if (account.password.length < 12) {
    throw new Error(`${account.role} test password must contain at least 12 characters.`)
  }
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function findUser(email: string) {
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const match = data.users.find(user => user.email?.toLowerCase() === email)
    if (match) return match
    if (data.users.length < 200) return null
  }
}

async function ensureAuthUser(account: TestAccount): Promise<User> {
  const existing = await findUser(account.email)
  const publicSafeRole = account.role === 'admin' ? 'customer' : account.role
  const attributes = {
    email: account.email,
    password: account.password,
    email_confirm: true,
    user_metadata: { full_name: account.fullName, role: publicSafeRole },
  }

  if (existing) {
    const { data, error } = await supabase.auth.admin.updateUserById(existing.id, attributes)
    if (error) throw error
    return data.user
  }

  const { data, error } = await supabase.auth.admin.createUser(attributes)
  if (error) throw error
  return data.user
}

async function ensureAccount(account: TestAccount) {
  const user = await ensureAuthUser(account)
  const { error } = await supabase.from('profiles').upsert({
    id: user.id,
    email: account.email,
    full_name: account.fullName,
    role: account.role,
    account_status: 'active',
  }, { onConflict: 'id' })
  if (error) throw error
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role,account_status')
    .eq('id', user.id)
    .single()
  if (profileError) throw profileError
  return {
    email: account.email,
    role: profile.role as TestRole,
    accountStatus: profile.account_status as string,
    emailConfirmed: Boolean(user.email_confirmed_at),
    id: user.id,
  }
}

const results = []
for (const account of accounts) results.push(await ensureAccount(account))

console.log('Phase 1 test users are ready. Passwords were not printed.')
for (const result of results) {
  console.log(`${result.role}: ${result.email} (${result.id}); status=${result.accountStatus}; emailConfirmed=${result.emailConfirmed}`)
}
