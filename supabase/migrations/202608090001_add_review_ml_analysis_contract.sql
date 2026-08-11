alter table public.reviews
  add column if not exists ml_model_prediction text check (ml_model_prediction in ('genuine', 'suspicious', 'likely_fake'));

alter table public.reviews
  add column if not exists ml_model_probability numeric(5,2) check (ml_model_probability between 0 and 1);

alter table public.reviews
  add column if not exists ml_model_confidence numeric(5,2) check (ml_model_confidence between 0 and 1);

alter table public.reviews
  add column if not exists ml_model_version text;

comment on column public.reviews.ml_model_prediction is 'Independent ML classifier prediction that does not overwrite deterministic review predictions.';
comment on column public.reviews.ml_model_probability is 'Independent ML classifier probability in the 0-1 range.';
comment on column public.reviews.ml_model_confidence is 'Independent ML classifier confidence in the 0-1 range.';
comment on column public.reviews.ml_model_version is 'Version identifier for the independent ML classifier artifact.';
