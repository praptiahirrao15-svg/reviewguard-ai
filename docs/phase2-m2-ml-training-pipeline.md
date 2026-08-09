# Phase 2 M2 training pipeline contract

## Implementation
The lightweight baseline training pipeline is implemented in TypeScript and lives in [scripts/train-ml-pipeline.ts](scripts/train-ml-pipeline.ts). It is intentionally self-contained and does not depend on Python, scikit-learn, or any other ML framework.

## Training data schema
Each CSV row represents one independently labelled review. The target is an independent human or dataset label and not any deterministic or Groq output.

### Required columns
- `reviewId`
- `label` (one of `genuine`, `suspicious`, `likely_fake`)
- `reviewTitle`
- `reviewText`
- `rating`
- `isVerifiedPurchase`
- deterministic feature columns from the shared review feature extractor
- anomaly/similarity indicators where available

### Optional columns
- reviewer/product identifiers for group-aware splitting if available
- additional derived text statistics

### Forbidden columns
- `admin_final_decision`
- `groq_explanation`
- `groq_output`
- `deterministic_prediction`
- `deterministic_probability`
- `ml_output`
- `trust_score`

## Features selected
The pipeline reuses deterministic numeric features that are already produced by the existing review-feature extractor and anomaly/similarity helpers, including:
- review length and text quality scores
- duplicate and similarity scores
- reviewer behaviour and product burst scores
- anomaly and rating-manipulation indicators
- verified-purchase and rating/consistency signals

## Leakage protections
- The target label is never derived from deterministic output, Groq output, or trust score.
- The training utility only consumes structured features and an independent label column.
- The default training entrypoint writes a portable JSON artifact to `artifacts/ml-model.json`.

## Model
- Primary model: Logistic Regression
- Purpose: lightweight, CPU-friendly, interpretable baseline for future inference

## Artifact
The exported JSON artifact contains:
- model type
- model version
- feature names/order
- coefficients
- intercept
- threshold
- label mapping
- preprocessing metadata
- training metadata
- evaluation summary

## Fixture
A small CSV fixture is available at [scripts/tests/ml-training-pipeline-fixture.csv](scripts/tests/ml-training-pipeline-fixture.csv) for local smoke checks and regression tests.
