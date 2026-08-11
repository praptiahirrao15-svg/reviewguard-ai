# Phase 2 M2 ML Architecture Plan

## Scope and constraints
- Preserve the current deterministic rules classifier, duplicate/similarity detection, reviewer anomaly detection, product anomaly detection, and the six-component trust score.
- Keep Groq explanation-only and do not let it influence the final review label.
- Do not train a model yet, do not add heavy ML libraries yet, and do not change the UI or database schema in this step.

## Reusable existing features
- Reuse the existing review feature extraction in [supabase/functions/_shared/feature-extractor.ts](supabase/functions/_shared/feature-extractor.ts) as the shared input vector for both deterministic and ML paths.
- Reuse the existing deterministic classification result shape in [supabase/functions/_shared/classifier.ts](supabase/functions/_shared/classifier.ts) so the ML output can be stored alongside it without overwriting the current rule-based prediction.
- Reuse the existing review analysis orchestration in [supabase/functions/analyze-review/index.ts](supabase/functions/analyze-review/index.ts) as the integration point for running an additional, independent ML inference step after deterministic features are computed.
- Reuse the existing review feature analysis and review rows in the database as the persistence boundary for future ML output fields.

## Proposed ML training dataset format
- Keep the training dataset as a lightweight tabular format with one row per review sample.
- Each row should include:
  - review text and title
  - rating and verified purchase flag
  - deterministic feature scores already produced by the existing extractor
  - anomaly snapshot values already produced by the current anomaly logic
  - similarity indicators already produced by the current similarity logic
  - labels from historical admin decisions or verified outcomes
- A compact JSON/CSV-friendly schema is recommended:
  - `review_id`
  - `label` (genuine, suspicious, likely_fake)
  - `text_features` (optional derived text stats if needed later)
  - `deterministic_features` (the numeric feature scores from the shared extractor)
  - `anomaly_features`
  - `similarity_features`
  - `source` (historical training source)

## Proposed algorithm
- Use a lightweight CPU-friendly model such as scikit-learn's logistic regression or linear SVM with TF-IDF-style text features only if needed later.
- For the first implementation, keep the ML model focused on the existing structured feature set rather than raw text embeddings.
- A small linear model is a good fit because it is fast on a Windows laptop, interpretable, and easy to persist as a plain JSON or joblib artifact.
- The model should output a separate prediction branch that does not alter the deterministic rule output.

## Training and evaluation approach
- Start with a small labeled historical set derived from existing review data and admin decisions.
- Split data into train/validation/test sets with a simple stratified split.
- Evaluate using accuracy, precision/recall for suspicious and likely_fake classes, and calibration quality.
- Prefer a simple baseline first and only add richer features after the baseline proves useful.

## Model persistence approach
- Persist the trained model as a small artifact in the repository or a configurable local storage path during Phase 2 M2 planning.
- Keep the persistence format simple and portable:
  - model coefficients/intercept
  - feature names in a fixed order
  - model version string
  - training metadata such as training date and class mapping
- For the initial architecture, a JSON-based model artifact is enough; a later step can swap to joblib or a more formal format without changing the inference interface.

## Inference integration point
- Add a new, independent inference step in [supabase/functions/analyze-review/index.ts](supabase/functions/analyze-review/index.ts) immediately after deterministic features are assembled and before the Groq explanation call.
- The ML step should consume the same feature bundle already computed for the deterministic classifier and produce:
  - `model_prediction`
  - `model_probability`
  - `model_confidence`
  - `model_version`
- The deterministic prediction and explanation remain untouched; the ML output is stored separately for future admin review.

## Database fields needed later
- The current schema already has review-level fields for deterministic outputs, but the new ML branch will eventually need dedicated columns such as:
  - `ml_model_prediction`
  - `ml_model_probability`
  - `ml_model_confidence`
  - `ml_model_version`
  - `ml_feature_vector` (optional JSONB)
  - `ml_inference_status`
  - `ml_error`
- For this planning step, no schema change is required; the fields are described for the next implementation phase.

## Explainability approach
- Keep explainability lightweight and model-agnostic.
- For each inference, record the top contributing features and their signed influence using the model's learned coefficients.
- This is separate from the existing Groq explanation and should remain a structured explanation artifact rather than a free-form LLM explanation.
- Groq remains explanation-only and must not alter or override the ML prediction.

## Tests required
- Add unit tests for the ML feature adapter that maps existing review features into the ML input vector.
- Add tests for the model wrapper that ensure it returns the required output fields and preserves the deterministic classifier output.
- Add integration tests that verify the analysis pipeline stores ML outputs without overwriting deterministic fields.
- Add tests that confirm Groq explanation remains separate and does not change the ML prediction.

## Recommended implementation order
1. Add a small ML feature adapter that reuses the existing feature extractor output.
2. Introduce an isolated ML inference wrapper with a placeholder model artifact.
3. Wire it into the analysis function behind a non-breaking path.
4. Add tests and only then consider a real training step.
