# Phase 2 Milestone 1 Acceptance Record

Date: 2026-08-09

Accepted branch: `phase-2-enhancements`

## Milestone objective

Phase 2 Milestone 1 introduced deterministic similarity evidence and anomaly snapshots for reviews, with role-scoped access controls and classifier updates that preserve deterministic predictions while keeping Groq explanation output separate from stored risk scores.

## Database additions

The milestone adds:

- `review_similarity_matches` for stored duplicate and near-duplicate evidence
- `review_anomaly_snapshots` for reviewer and product anomaly analytics
- normalized review text helpers and comparison fields for deterministic similarity evaluation
- index support for similarity lookup and anomaly scoring
- RLS policies that keep similarity and anomaly evidence scoped to the relevant customer, seller, or administrator context

## Similarity architecture

The similarity system supports:

- exact duplicate detection
- near-duplicate detection
- templated similarity detection
- cross-product duplicate evidence
- stored similarity evidence linked to review pairs

## Reviewer anomaly logic

Reviewer anomaly calculations summarize:

- recent review volume
- extreme rating ratios
- unverified review ratios
- cross-product duplicate counts

## Product anomaly logic

Product anomaly calculations summarize:

- recent review volume
- recent five-star and one-star review ratios
- verified review ratios
- rating shift over time
- maximum similarity scores
- derived anomaly signals

## Classifier version

The deterministic classifier remains on `reviewguard-rules-v1.1.0`.

## Groq explanation-only design

Groq remains explanation-only. The deterministic classifier continues to decide the stored label, probability, and confidence. Groq output is displayed separately and cannot alter the stored classification outcome.

## RLS results

Role-based access checks confirm:

- anonymous users cannot access protected evidence
- customers can view evidence for their own reviews only
- sellers can view evidence for owned products only
- administrators can access evidence panels for investigation workflows
- calculated-data writes remain restricted to service-role-only paths

## Manual customer / seller / admin acceptance

Manual acceptance verified:

- administrator similarity evidence panels and duplicate evidence states
- reviewer and product anomaly displays
- seller analytics and owned-product isolation
- customer review evidence access and denial of unrelated access

## Automated test results

Automated verification completed successfully with:

- TypeScript typecheck: passed
- ESLint: passed
- Vitest: 24 files, 89 tests passed
- Production build: passed

## Deployment status

Supabase migration synchronization is present for the local and remote migration ledger.

Deployed Edge Functions observed as active:

- `analyze-review` version 16
- `send-review-alert` version 7

## Security-key correction

The browser-facing Supabase key remains publishable/anonymous in the client environment, while service-role access is reserved for server-side usage only. The browser and service-role key material are distinct.

## Known limitations

- Production Resend delivery remains unverified.
- Local database lint requires a running local Supabase instance and Docker-backed Postgres service.

