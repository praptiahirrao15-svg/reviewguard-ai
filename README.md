# ReviewGuard AI

ReviewGuard AI is the Phase 1 implementation of **Explainable Fake Review Detection and Product Trust Scoring for E-commerce Platforms**. It is a working React/Supabase e-commerce review platform with customer, seller, and administrator roles; deterministic review-risk detection; Groq-generated explanations; six-component product trust; closed-loop administrator decisions; and auditable email-alert attempts.

> This classification is a risk assessment based on measurable review, reviewer and product signals. It supports moderation and is not definitive proof of fraud.

## 1. Project overview

Customers browse products, submit one review per product, and see how measurable signals produced a risk label. Sellers manage only their own catalogue and see scoped review/trust analytics. Administrators investigate evidence, record a final decision without overwriting the original prediction, manage account risk, and tune future classifier thresholds.

The primary label and probability are deterministic. Groq is explanation-only: it cannot return or change the stored prediction, probability, or confidence.

## 2. Main features

- Email/password authentication with `customer`, `seller`, and `admin` profiles.
- Public product catalogue, search/filtering, product details, ratings, approved reviews, seller name, and trust level.
- Purchase-linked review verification and database-enforced one-review-per-user/product.
- Server-side feature extraction for text, reviewer behaviour, duplicates/similarity, and product anomalies.
- Reproducible 18-signal weighted classifier with administrator-configurable integer thresholds.
- Groq plain-language explanation with strict output validation, timeout, retry, and failure isolation.
- Exact six-component product trust score and immutable trust history.
- Deterministic reviewer credibility and seller reliability.
- Customer dashboard, seller dashboard/product management/analytics/alerts, and administrator dashboards.
- Dedicated administrator investigation, recoverable review hiding, account warning/suspension, and feedback storage.
- Resend HTML alerts with production and safe mock modes, deduplication, escaping, and delivery logging.
- Responsive layouts, charts, badges, skeletons, empty/error states, toasts, and accessible confirmation dialogs.

## 3. Technology stack

- React 19, TypeScript, Vite, Tailwind CSS 4
- React Router, React Hook Form, Zod
- Supabase Auth, PostgreSQL, Row Level Security, Edge Functions
- Groq API for explanation only
- Resend API for transactional email
- Recharts, Lucide React, Sonner
- Vitest and React Testing Library

Firebase is not used. Groq, Resend, internal-alert, and service-role secrets never enter React code.

## 4. System architecture

```mermaid
flowchart LR
  C[Customer] --> SPA[React + Vite SPA]
  S[Seller] --> SPA
  A[Administrator] --> SPA
  SPA -->|JWT and anon key| AUTH[Supabase Auth]
  SPA -->|RLS-scoped queries and RPCs| DB[(Supabase PostgreSQL)]
  SPA -->|review ID and customer/admin JWT| ANALYZE[analyze-review Edge Function]
  ANALYZE --> FEATURES[Deterministic feature extractor]
  FEATURES --> RULES[Weighted rule classifier]
  RULES -->|prediction saved first| DB
  RULES -->|fixed result and evidence| GROQ[Groq explanation API]
  GROQ -->|explanation-only JSON| ANALYZE
  ANALYZE --> TRUST[Credibility and trust RPCs]
  TRUST --> DB
  ANALYZE -->|server-only internal secret| ALERT[send-review-alert]
  A -->|final Likely Fake| ALERT
  ALERT -->|production only| RESEND[Resend API]
  ALERT -->|attempt/result| DB
```

## 5. Review-analysis sequence

```mermaid
sequenceDiagram
  actor Customer
  participant UI as React UI
  participant DB as PostgreSQL/RLS
  participant Edge as analyze-review
  participant Rules as Deterministic engine
  participant Groq
  participant Alert as send-review-alert
  Customer->>UI: Submit rating, title, and text
  UI->>UI: Zod validation
  UI->>DB: Insert pending review
  DB->>DB: Verify owner/purchase, reset protected fields, rate limit
  UI->>Edge: reviewId plus access token
  Edge->>DB: Verify owner/admin and load real context
  Edge->>Rules: Extract features and calculate risk
  Rules-->>Edge: Fixed label, probability, confidence, evidence
  Edge->>DB: Save prediction and feature row
  Edge->>Groq: Fixed result and evidence; explanation requested
  alt Groq succeeds
    Groq-->>Edge: Explanation-only strict JSON
    Edge->>DB: Store groq_explanation separately
  else Groq fails
    Edge->>DB: Keep prediction; mark explanation failed
  end
  Edge->>DB: Recalculate credibility and six-part trust
  opt probability >= 61 or product/account condition
    Edge-->>Alert: Background server-only alert
    Alert->>DB: Store sent, failed, mocked, or suppressed result
  end
  Edge-->>UI: Prediction is available
```

## 6. Database relationships

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : owns
  PROFILES ||--o{ PRODUCTS : sells
  CATEGORIES ||--o{ PRODUCTS : groups
  PROFILES ||--o{ PURCHASES : makes
  PRODUCTS ||--o{ PURCHASES : contains
  PROFILES ||--o{ REVIEWS : writes
  PRODUCTS ||--o{ REVIEWS : receives
  PURCHASES o|--o| REVIEWS : verifies
  REVIEWS ||--o| REVIEW_FEATURE_ANALYSIS : has
  REVIEWS ||--o{ ADMIN_DECISIONS : receives
  PROFILES ||--o{ ADMIN_DECISIONS : records
  REVIEWS ||--o{ MODERATION_LOGS : audits
  PRODUCTS ||--o{ TRUST_SCORE_HISTORY : tracks
  REVIEWS o|--o{ EMAIL_ALERTS : triggers
  PROFILES ||--o{ NOTIFICATIONS : receives
  PROFILES ||--o{ SYSTEM_AUDIT_LOGS : acts
```

## 7. Folder structure

```text
src/
  components/
    admin/ common/ layout/ products/ reviews/ seller/
  features/auth/           session and profile context
  pages/                   public, customer, seller, and admin route pages
  routes/                  authenticated and role guards plus tests
  services/                Supabase data access
  trust-score/             six-component trust and credibility domain functions
  validation/              Zod review, explanation, decision, and settings schemas
  test/                    deterministic pipeline and integration-boundary tests
  types/ lib/
supabase/
  migrations/              additive schema/RLS/function changes
  functions/
    _shared/               extractor, classifier, schemas, alert utilities
    analyze-review/
    send-review-alert/
  seed.sql                 fictional seed; no Auth passwords
scripts/
  phase1-demo.ps1          safe live end-to-end demonstration
```

## 8. Database schema

Core tables:

- `profiles`: role, account state, credibility, completion, activity time.
- `categories`, `products`: seller ownership, reliability, metrics, and current trust.
- `purchases`: completed order evidence for verified reviews.
- `reviews`: customer content, immutable deterministic prediction, separate Groq explanation, separate final admin decision, and compatibility columns.
- `review_feature_analysis`: all measured feature scores, rule evidence, and contributions.
- `classification_settings`: thresholds and the 18 classifier weights.
- `trust_score_history`: current score plus all six required components for every recalculation.
- `admin_decisions`: original model result, final human decision, override reason, model version, and retraining state.
- `moderation_logs`, `notifications`, `system_audit_logs`, `review_rate_limits`, `email_alerts`.

Applied Phase 1 migrations:

1. `202608050003_add_seller_role.sql`
2. `202608050004_phase1_core_schema.sql`
3. `202608050005_deterministic_analysis_limits.sql`
4. `202608050006_trust_and_credibility.sql`
5. `202608050007_admin_feedback_workflow.sql`
6. `202608050008_customer_review_boundary.sql`

The original `001` and `002` migrations remain unchanged. New migrations are additive and preserve legacy compatibility fields.

## 9. Deterministic classifier

The classifier uses the weights stored in `classification_settings.rule_weights`:

- Text signals (40): promotional 7, generic 5, repetition 6, rating/sentiment mismatch 7, links 5, emphasis 3, irrelevance 4, limited text quality 3.
- Reviewer behaviour (35): account age 5, frequency 8, extreme-rating history 5, unverified purchase 6, cross-product duplicates 7, credibility 4.
- Product/similarity (25): duplicate similarity 10, burst 6, rating manipulation 5, abnormal unverified ratio 4.

Each feature is clamped to 0–100. Its contribution is `feature score × configured weight / 100`. Contributions are normalized by the total configured weight and rounded to an integer probability. Defaults:

- `0–30`: Genuine
- `31–60`: Suspicious
- `61–100`: Likely Fake

Confidence is deterministic and depends on material evidence count and distance from a decision boundary. Negative wording, short text, grammar, an unverified purchase, or an extreme rating cannot individually produce a fake classification.

## 10. Product trust-score formula

For analysed, non-rejected reviews:

```text
Trust Score =
  0.25 × Verified Purchase Score
  + 0.25 × Genuine Review Score
  + 0.15 × Rating Consistency Score
  + 0.15 × Reviewer Credibility Score
  + 0.10 × Review Quality Score
  + 0.10 × Seller Reliability Score
```

- Verified purchase: valid completed-purchase percentage.
- Genuine review: final admin label when present, otherwise model label; Genuine=100, Suspicious/Under Review=50, Likely Fake=0.
- Rating consistency: distribution, sentiment alignment, and recent-versus-historical rating consistency, with floors that avoid punishing ordinary disagreement.
- Reviewer credibility: average contributing reviewer score.
- Review quality: relevance, specificity, limited spam/repetition, and a neutral helpfulness value until votes exist.
- Seller reliability: status, product trust, confirmed-fake history, product completeness, age, and moderation history; new sellers start neutral rather than zero.

All components and the final result are clamped to 0–100. Levels: 80–100 Highly Trusted; 60–79 Trusted; 40–59 Moderate Risk; 20–39 Suspicious; 0–19 High Risk.

## 11. Reviewer credibility

Credibility uses account age (15%), verified purchase history (15%), genuine decision/model history (20%), review frequency (10%), report history (10%), confirmed-fake history (15%), product diversity (5%), helpfulness (5%), and profile completion (5%). Phase 1 has no report/helpfulness tables, so these two inputs are explicitly neutral (50), never fabricated. Warning subtracts 15 points; suspension caps at 20; disabled accounts score 0.

## 12. Authentication and RLS

- Public registration accepts only Customer or Seller metadata. The Auth trigger converts any other requested public role to Customer.
- Customers may insert only their own review and only with an active/warned customer profile.
- Purchase verification and every analysis field are database-controlled.
- Sellers may select/update/archive only their own products, and view only their products’ reviews/features/decisions/trust history.
- Sellers cannot update trust, counts, analysis, or moderation fields.
- Administrators use audited RPCs for decisions, account actions, and classifier settings.
- `admin_decisions`, rate limits, trust history writes, audit logs, and alert logs do not expose browser insert policies.
- Security-definer helpers use an explicit `search_path=public`.

## 13. Environment variables

Copy `.env.example` to `.env`. Only these belong in the Vite/static-host environment:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_ANON_OR_PUBLISHABLE_KEY
```

These are server-side Edge Function secrets and must never use a `VITE_` prefix:

```dotenv
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
GROQ_API_KEY=
GROQ_MODEL=llama-3.3-70b-versatile
RESEND_API_KEY=
RESEND_FROM_EMAIL=
ADMIN_ALERT_EMAIL=
APP_URL=
EMAIL_DELIVERY_MODE=mock
ALERT_INTERNAL_SECRET=
```

Generate `ALERT_INTERNAL_SECRET` with at least 32 random bytes. Do not reuse an Auth/JWT/API key.

### Interactive Phase 1 test users

Keep test credentials only in the ignored local `.env` file. Add unique test-only
email addresses and strong passwords of at least 12 characters:

```dotenv
TEST_CUSTOMER_EMAIL=
TEST_CUSTOMER_PASSWORD=
TEST_SELLER_EMAIL=
TEST_SELLER_PASSWORD=
TEST_ADMIN_EMAIL=
TEST_ADMIN_PASSWORD=
```

The same `.env` must contain `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
Create or update the three accounts with:

```bash
npm run test-users:create
```

The command confirms account emails, roles, and IDs but never prints passwords.
It does not delete users or application data. Customer and seller roles are assigned
server-side, and the administrator role is assigned only through the service-role
client. Public registration exposes only customer and seller roles; it cannot create
an administrator. Never commit `.env` or copy test passwords into migrations.

## 14. Local installation

Requirements: Node.js 20.19+, npm, Supabase CLI, and a Supabase project.

```bash
npm install
cp .env.example .env
npm run dev
```

Windows PowerShell equivalent: `Copy-Item .env.example .env`.

## 15. Supabase setup and migrations

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --linked --dry-run
npx supabase db push --linked
npx supabase db lint --linked --level warning
```

For a disposable local Supabase environment, `npx supabase db reset` applies migrations and `supabase/seed.sql`. Never run a reset against production.

## 16. Groq setup

```bash
npx supabase secrets set GROQ_API_KEY=YOUR_KEY GROQ_MODEL=llama-3.3-70b-versatile
```

`analyze-review` authenticates the caller, validates the UUID, verifies ownership/admin status, applies an hourly rate limit, loads real database history, extracts features, saves the deterministic result, and then calls Groq. Groq receives the already-fixed result/evidence and returns explanation fields only. Invalid JSON or a timeout sets `explanation_status=failed` while leaving `analysis_status=completed` and the model prediction intact.

## 17. Resend setup

Development/mock mode is safe and auditable:

```bash
npx supabase secrets set EMAIL_DELIVERY_MODE=mock
```

It creates an `email_alerts` row with `delivery_status=mocked` and sends no email. For production:

1. Verify a sending domain in Resend.
2. Configure a sender on that verified domain and an administrator recipient.
3. Run:

```bash
npx supabase secrets set RESEND_API_KEY=YOUR_KEY
npx supabase secrets set RESEND_FROM_EMAIL=alerts@YOUR_VERIFIED_DOMAIN
npx supabase secrets set ADMIN_ALERT_EMAIL=moderation@YOUR_DOMAIN
npx supabase secrets set APP_URL=https://YOUR_DEPLOYED_APP
npx supabase secrets set EMAIL_DELIVERY_MODE=production
```

A delivery is `sent` only when Resend returns a real message ID and that ID is stored. A failed email never rolls back analysis. Current repository validation used mock mode; production Resend delivery remains unverified until credentials are supplied.

## 18. Edge Function deployment

Both functions validate authentication internally. They are deployed with gateway verification disabled to support the project’s current key configuration; this does not make them public:

```bash
npx supabase functions deploy analyze-review --no-verify-jwt
npx supabase functions deploy send-review-alert --no-verify-jwt
```

`analyze-review` requires a real user JWT and owner/admin access. `send-review-alert` requires either the server-only `ALERT_INTERNAL_SECRET` or a verified active administrator JWT. The deleted legacy `send-alert` function must not be redeployed.

## 19. Secure account creation

Customer or seller:

1. Open `/register`.
2. Select Customer or Seller.
3. Confirm the email if confirmation is enabled.

First administrator:

1. Register a normal Customer account and confirm it.
2. In the Supabase SQL editor as project owner, run a narrowly targeted update:

```sql
update public.profiles
set role='admin'
where id=(select id from auth.users where email='YOUR_ADMIN_EMAIL');
```

3. Sign out and sign back in. Never expose an Admin choice in public registration.

## 20. Seed and end-to-end demonstration

`supabase/seed.sql` provides at least three categories, eight fictional products, trust history, and (when a customer profile exists) completed purchases plus Genuine/Suspicious/Likely Fake sample reviews. It contains no Auth password.

For the live workflow on Windows:

```powershell
./scripts/phase1-demo.ps1
```

The script:

- creates/refreshes isolated Customer, Seller, and Administrator demo users through the Auth Admin API;
- generates passwords in memory and never prints or writes them;
- recreates only fixed `41…`/`42…`/`43…` demo IDs;
- creates seller products and completed purchases;
- inserts and analyses reviews sequentially;
- invokes real Groq through the deployed Edge Function;
- verifies a Genuine, Suspicious, and Likely Fake prediction;
- stores automatic and final-decision alert attempts;
- records an admin override in `admin_decisions`;
- verifies trust-history growth.

Demo accounts use `phase1.customer@example.com`, `phase1.seller@example.com`, and `phase1.admin@example.com`. Because runtime passwords are discarded, send a password-reset link from Supabase Auth before interactive login.

The validated live run produced 11% and 8% Genuine, 41% Suspicious, and 63% Likely Fake; all explanations completed; the admin override was stored; trust-history rows for the moderated product increased from 1 to 3; and both alert triggers were logged as `mocked`.

## 21. Testing and quality commands

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Tests cover review validation, explanation-only Groq output, failed-provider persistence, deterministic feature/classifier cases, configurable boundaries, score clamping, exact trust arithmetic/components, credibility/status rules, protected/customer/seller/admin routes, administrator override/settings validation, ProductCard/badges, API error handling, HTML escaping, alert triggers, and non-blocking alert failures.

## 22. Deployment guidance

1. Apply migrations and deploy both Edge Functions.
2. Configure Edge secrets and keep only the two `VITE_` values in the static host.
3. Build with `npm run build` and deploy `dist/` to a static host.
4. Configure SPA fallback to `index.html`.
5. Add deployed URLs to Supabase Auth redirect configuration.
6. Set `APP_URL` to the deployed origin.
7. Switch email to production only after Resend domain verification.
8. Restrict CORS to trusted origins and add gateway CAPTCHA/abuse controls for production.

## 23. Security considerations

- No service, Groq, Resend, or internal-alert key appears in React or tracked environment files.
- Review text is rendered as React text; `dangerouslySetInnerHTML` is not used.
- Email database values are escaped before entering HTML.
- Output schemas are strict, scores are clamped, requests time out, UUIDs are validated, and errors are user-safe.
- Database triggers independently clear crafted analysis values and prevent customer/seller edits to protected columns.
- Hourly submission and analysis limits complement the unique review constraint.
- Account actions, threshold changes, and final decisions write audit records.
- Similarity uses review text only. No IP address or device fingerprint is collected or invented.

## 24. Known limitations

- Rule-based and LLM-assisted systems can be wrong; human review remains required.
- Phase 1 uses lexical Jaccard similarity, not embeddings or a trained supervised model.
- Report counts and helpfulness votes do not exist yet and therefore use documented neutral credibility/quality inputs.
- Image management accepts HTTPS URLs; managed Storage upload is not part of Phase 1.
- Email delivery is currently validated in mock mode because Resend credentials were not provided.
- The Vite bundle emits a size warning; route-level lazy loading is a future optimization.

## 25. Future Phase 2 and Phase 3 work

Phase 1 intentionally stops here. Possible later work includes supervised training from `admin_decisions`, queued retraining/version promotion, embedding-based duplicate search, report/helpfulness workflows, Supabase Storage image uploads, alert retry/dead-letter queues, pagination, password-reset UI, broader accessibility/end-to-end browser testing, internationalization, and production observability.

## Phase 2 Milestone 1: scalable deterministic similarity and anomalies

Milestone 1 adds database-backed comparison evidence without introducing a trained model. PostgreSQL maintains a comparison-only normalized review and SHA-256 hash, uses a `pg_trgm` GIN index for bounded candidate retrieval, and persists only the top configured exact, near-duplicate, templated, or cross-product matches. Original review text is never changed.

`review_anomaly_snapshots` stores measurable reviewer activity, extreme-rating and verification ratios, cross-product duplication, product bursts, recent rating concentration, rating shift, wording similarity, and safeguarded product-level concentrations. Products with fewer than the minimum useful history do not receive rating-shift or concentration penalties.

Classifier `reviewguard-rules-v1.1.0` retains the 18-rule, 100-point weighting model. Compared with v1.0.0, promotional language is 6, generic language 4, cross-product duplicates 6, duplicate similarity 8, product burst 8, rating manipulation 6, and abnormal verified ratio 6. The remaining weights are unchanged. A similarity-only result is capped at Suspicious and cannot independently produce Likely Fake.

The analysis order is deterministic: normalize/hash, retrieve indexed candidates, persist matches, calculate/store anomalies, extract features, classify, and save the fixed prediction. Groq receives the fixed result afterward and remains explanation-only. Similarity, explanation, alert, credibility, and trust-score failures are isolated so a completed deterministic prediction is not erased.

Similarity thresholds and retrieval limits are stored in `classification_settings`: exact 100, near duplicate 85–99, templated 70–84, candidate limit 60, stored-match limit 10, and a 30-day cross-product candidate window. Browser clients have scoped read access but no write policy for calculated similarity or anomaly tables.
