-- Phase 1 additive schema. Existing users, products, reviews and compatibility columns are preserved.
alter table public.profiles add column if not exists account_status text not null default 'active';
alter table public.profiles add column if not exists credibility_score numeric(5,2) not null default 50 check(credibility_score between 0 and 100);
alter table public.profiles add column if not exists profile_completion_score numeric(5,2) not null default 50 check(profile_completion_score between 0 and 100);
alter table public.profiles add column if not exists last_active_at timestamptz not null default now();
alter table public.profiles drop constraint if exists profiles_account_status_check;
alter table public.profiles add constraint profiles_account_status_check check(account_status in('active','warned','suspended','disabled'));

alter table public.products add column if not exists seller_id uuid references public.profiles(id) on delete set null;
alter table public.products add column if not exists seller_reliability_score numeric(5,2) not null default 50 check(seller_reliability_score between 0 and 100);
alter table public.products add column if not exists seller_display_name text;

create table if not exists public.classification_settings(
  id uuid primary key default gen_random_uuid(),
  genuine_max_probability numeric(5,2) not null default 30 check(genuine_max_probability between 0 and 100),
  suspicious_max_probability numeric(5,2) not null default 60 check(suspicious_max_probability between 0 and 100),
  likely_fake_min_probability numeric(5,2) not null default 61 check(likely_fake_min_probability between 0 and 100),
  rule_weights jsonb not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint classification_threshold_order check(genuine_max_probability < suspicious_max_probability and suspicious_max_probability < likely_fake_min_probability)
);
insert into public.classification_settings(id,rule_weights) values(
  '00000000-0000-4000-8000-000000000001',
  '{"promotionalLanguage":7,"genericLanguage":5,"repetition":6,"ratingSentimentMismatch":7,"spamLinks":5,"capitalizationPunctuation":3,"productIrrelevance":4,"poorTextQuality":3,"newAccount":5,"rapidFrequency":8,"extremeRatingHistory":5,"unverifiedPurchase":6,"crossProductDuplicates":7,"lowReviewerCredibility":4,"duplicateSimilarity":10,"productBurst":6,"ratingManipulation":5,"abnormalVerifiedRatio":4}'::jsonb
) on conflict(id) do nothing;

alter table public.reviews add column if not exists model_prediction text check(model_prediction in('genuine','suspicious','likely_fake'));
alter table public.reviews add column if not exists model_probability numeric(5,2) check(model_probability between 0 and 100);
alter table public.reviews add column if not exists model_confidence numeric(5,2) check(model_confidence between 0 and 100);
alter table public.reviews add column if not exists rule_score numeric(5,2) check(rule_score between 0 and 100);
alter table public.reviews add column if not exists text_risk_score numeric(5,2) check(text_risk_score between 0 and 100);
alter table public.reviews add column if not exists behaviour_risk_score numeric(5,2) check(behaviour_risk_score between 0 and 100);
alter table public.reviews add column if not exists similarity_risk_score numeric(5,2) check(similarity_risk_score between 0 and 100);
alter table public.reviews add column if not exists product_anomaly_score numeric(5,2) check(product_anomaly_score between 0 and 100);
alter table public.reviews add column if not exists groq_explanation jsonb;
alter table public.reviews add column if not exists explanation_status text not null default 'not_started' check(explanation_status in('not_started','processing','completed','failed'));
alter table public.reviews add column if not exists classifier_model_version text;
alter table public.reviews add column if not exists prediction_created_at timestamptz;
alter table public.reviews add column if not exists administrator_final_decision text check(administrator_final_decision in('genuine','suspicious','likely_fake','under_review'));
alter table public.reviews add column if not exists administrator_override_reason text;
alter table public.reviews add column if not exists final_label text check(final_label in('genuine','suspicious','likely_fake','under_review'));
alter table public.reviews add column if not exists reviewed_by_admin uuid references public.profiles(id) on delete set null;
alter table public.reviews add column if not exists reviewed_at timestamptz;

create table if not exists public.review_feature_analysis(
  id uuid primary key default gen_random_uuid(), review_id uuid unique not null references public.reviews(id) on delete cascade,
  review_length_score numeric(5,2) not null check(review_length_score between 0 and 100),
  repetition_score numeric(5,2) not null check(repetition_score between 0 and 100),
  promotional_language_score numeric(5,2) not null check(promotional_language_score between 0 and 100),
  capitalization_score numeric(5,2) not null check(capitalization_score between 0 and 100),
  punctuation_score numeric(5,2) not null check(punctuation_score between 0 and 100),
  spam_link_score numeric(5,2) not null check(spam_link_score between 0 and 100),
  rating_sentiment_mismatch_score numeric(5,2) not null check(rating_sentiment_mismatch_score between 0 and 100),
  generic_language_score numeric(5,2) not null check(generic_language_score between 0 and 100),
  product_relevance_score numeric(5,2) not null check(product_relevance_score between 0 and 100),
  exact_duplicate_score numeric(5,2) not null check(exact_duplicate_score between 0 and 100),
  near_duplicate_score numeric(5,2) not null check(near_duplicate_score between 0 and 100),
  review_frequency_score numeric(5,2) not null check(review_frequency_score between 0 and 100),
  account_age_risk_score numeric(5,2) not null check(account_age_risk_score between 0 and 100),
  rating_extremity_score numeric(5,2) not null check(rating_extremity_score between 0 and 100),
  unverified_purchase_risk_score numeric(5,2) not null check(unverified_purchase_risk_score between 0 and 100),
  product_review_burst_score numeric(5,2) not null check(product_review_burst_score between 0 and 100),
  reviewer_credibility_score numeric(5,2) not null check(reviewer_credibility_score between 0 and 100),
  detected_rules jsonb not null default '[]', extracted_features jsonb not null default '{}',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.admin_decisions(
  id uuid primary key default gen_random_uuid(), review_id uuid not null references public.reviews(id) on delete cascade,
  admin_id uuid not null references public.profiles(id), original_prediction text not null,
  original_probability numeric(5,2) not null check(original_probability between 0 and 100),
  final_decision text not null check(final_decision in('genuine','suspicious','likely_fake','under_review')),
  override_reason text, notes text, model_version text, used_for_training boolean not null default true,
  retraining_status text not null default 'not_queued' check(retraining_status in('not_queued','queued','included','rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.notifications(
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null, title text not null, message text not null, action_url text, read_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.system_audit_logs(
  id uuid primary key default gen_random_uuid(), actor_id uuid references public.profiles(id) on delete set null,
  action text not null, entity_type text not null, entity_id uuid, metadata jsonb not null default '{}', created_at timestamptz not null default now()
);
create table if not exists public.review_rate_limits(
  user_id uuid primary key references public.profiles(id) on delete cascade,
  window_started_at timestamptz not null default now(), submission_count integer not null default 0,
  analysis_count integer not null default 0, updated_at timestamptz not null default now()
);

alter table public.trust_score_history add column if not exists verified_purchase_score numeric(5,2) not null default 0;
alter table public.trust_score_history add column if not exists genuine_review_score numeric(5,2) not null default 0;
alter table public.trust_score_history add column if not exists reviewer_credibility_component numeric(5,2) not null default 50;
alter table public.trust_score_history add column if not exists review_quality_component numeric(5,2) not null default 50;
alter table public.trust_score_history add column if not exists seller_reliability_component numeric(5,2) not null default 50;

create index if not exists products_seller_idx on public.products(seller_id,is_active);
create index if not exists reviews_model_prediction_idx on public.reviews(model_prediction,model_probability);
create index if not exists reviews_final_label_idx on public.reviews(final_label);
create index if not exists feature_review_idx on public.review_feature_analysis(review_id);
create index if not exists decisions_review_created_idx on public.admin_decisions(review_id,created_at desc);
create index if not exists notifications_user_unread_idx on public.notifications(user_id,read_at,created_at desc);
create index if not exists audit_entity_created_idx on public.system_audit_logs(entity_type,entity_id,created_at desc);

create or replace function public.is_seller(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from profiles where id=uid and role::text='seller' and account_status in('active','warned'))
$$;
create or replace function public.owns_product(target_product_id uuid, uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from products where id=target_product_id and seller_id=uid)
$$;
revoke all on function public.is_seller(uuid) from public;
revoke all on function public.owns_product(uuid,uuid) from public;
grant execute on function public.is_seller(uuid),public.owns_product(uuid,uuid) to authenticated;

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
declare requested_role text := coalesce(new.raw_user_meta_data->>'role','customer');
begin
  if requested_role not in('customer','seller') then requested_role := 'customer'; end if;
  insert into profiles(id,full_name,email,role,profile_completion_score)
  values(new.id,coalesce(nullif(new.raw_user_meta_data->>'full_name',''),'New customer'),coalesce(new.email,''),requested_role::public.user_role,60);
  return new;
end $$;

create or replace function public.protect_profile_role() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.role()<>'service_role' and not public.is_admin() and (
    new.role is distinct from old.role or new.account_status is distinct from old.account_status or
    new.credibility_score is distinct from old.credibility_score or new.profile_completion_score is distinct from old.profile_completion_score
  ) then raise exception 'protected profile fields cannot be changed'; end if;
  new.updated_at=now(); new.last_active_at=now(); return new;
end $$;

-- Keep deterministic analysis and administrator decisions server-owned. Customers may
-- still edit pending review content; doing so invalidates every prior analysis result.
create or replace function public.protect_review_analysis() returns trigger
language plpgsql security definer set search_path=public as $$
declare privileged boolean := auth.role() = 'service_role' or public.is_admin();
begin
  if not privileged then
    if new.user_id is distinct from old.user_id or new.product_id is distinct from old.product_id or
       new.purchase_id is distinct from old.purchase_id or
       new.is_verified_purchase is distinct from old.is_verified_purchase or
       new.moderation_status is distinct from old.moderation_status or
       new.administrator_final_decision is distinct from old.administrator_final_decision or
       new.administrator_override_reason is distinct from old.administrator_override_reason or
       new.final_label is distinct from old.final_label or
       new.reviewed_by_admin is distinct from old.reviewed_by_admin or
       new.reviewed_at is distinct from old.reviewed_at then
      raise exception 'protected review fields cannot be changed';
    end if;
    if new.title is distinct from old.title or new.review_text is distinct from old.review_text or
       new.rating is distinct from old.rating then
      new.ai_label = null; new.fake_probability = null; new.authenticity_score = null;
      new.confidence_score = null; new.sentiment = null; new.explanation_summary = null;
      new.detected_signals = '[]'; new.highlighted_phrases = '[]'; new.model_name = null;
      new.analysed_at = null; new.analyzed_at = null; new.analysis_error = null;
      new.analysis_status = 'not_started'; new.model_prediction = null;
      new.model_probability = null; new.model_confidence = null; new.rule_score = null;
      new.text_risk_score = null; new.behaviour_risk_score = null;
      new.similarity_risk_score = null; new.product_anomaly_score = null;
      new.groq_explanation = null; new.explanation_status = 'not_started';
      new.classifier_model_version = null; new.prediction_created_at = null;
    elsif new.ai_label is distinct from old.ai_label or
       new.fake_probability is distinct from old.fake_probability or
       new.authenticity_score is distinct from old.authenticity_score or
       new.confidence_score is distinct from old.confidence_score or
       new.sentiment is distinct from old.sentiment or
       new.explanation_summary is distinct from old.explanation_summary or
       new.detected_signals is distinct from old.detected_signals or
       new.highlighted_phrases is distinct from old.highlighted_phrases or
       new.model_name is distinct from old.model_name or
       new.analysed_at is distinct from old.analysed_at or
       new.analyzed_at is distinct from old.analyzed_at or
       new.analysis_status is distinct from old.analysis_status or
       new.analysis_error is distinct from old.analysis_error or
       new.model_prediction is distinct from old.model_prediction or
       new.model_probability is distinct from old.model_probability or
       new.model_confidence is distinct from old.model_confidence or
       new.rule_score is distinct from old.rule_score or
       new.text_risk_score is distinct from old.text_risk_score or
       new.behaviour_risk_score is distinct from old.behaviour_risk_score or
       new.similarity_risk_score is distinct from old.similarity_risk_score or
       new.product_anomaly_score is distinct from old.product_anomaly_score or
       new.groq_explanation is distinct from old.groq_explanation or
       new.explanation_status is distinct from old.explanation_status or
       new.classifier_model_version is distinct from old.classifier_model_version or
       new.prediction_created_at is distinct from old.prediction_created_at then
      raise exception 'analysis fields cannot be changed';
    end if;
  end if;
  new.updated_at = now(); return new;
end $$;

create or replace function public.protect_product_metrics() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.role()<>'service_role' and not public.is_admin() then
    if tg_op='INSERT' then
      if new.seller_id is distinct from auth.uid() or not public.is_seller() then raise exception 'invalid seller'; end if;
      new.trust_score=50;new.trust_level='Moderate Risk';new.average_rating=0;new.total_reviews=0;
      new.genuine_reviews=0;new.suspicious_reviews=0;new.fake_reviews=0;new.likely_fake_reviews=0;
      new.seller_reliability_score=50;
      select full_name into new.seller_display_name from profiles where id=auth.uid();
    elsif new.seller_id is distinct from old.seller_id or new.trust_score<>old.trust_score or
      new.trust_level<>old.trust_level or new.average_rating<>old.average_rating or
      new.total_reviews<>old.total_reviews or new.genuine_reviews<>old.genuine_reviews or
      new.suspicious_reviews<>old.suspicious_reviews or new.fake_reviews<>old.fake_reviews or
      new.likely_fake_reviews<>old.likely_fake_reviews or new.seller_reliability_score<>old.seller_reliability_score
    then raise exception 'protected product metrics cannot be changed'; end if;
  end if; new.updated_at=now(); return new;
end $$;
drop trigger if exists protect_product_metrics on public.products;
create trigger protect_product_metrics before insert or update on public.products for each row execute function public.protect_product_metrics();

alter table public.classification_settings enable row level security;
alter table public.review_feature_analysis enable row level security;
alter table public.admin_decisions enable row level security;
alter table public.notifications enable row level security;
alter table public.system_audit_logs enable row level security;
alter table public.review_rate_limits enable row level security;

create policy classification_admin_read on public.classification_settings for select to authenticated using(public.is_admin());
create policy classification_admin_update on public.classification_settings for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy profiles_admin_update on public.profiles for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy seller_products_read on public.products for select to authenticated using(public.is_seller() and seller_id=auth.uid());
create policy seller_products_insert on public.products for insert to authenticated with check(public.is_seller() and seller_id=auth.uid());
create policy seller_products_update on public.products for update to authenticated using(public.is_seller() and seller_id=auth.uid()) with check(seller_id=auth.uid());
create policy seller_products_delete on public.products for delete to authenticated using(public.is_seller() and seller_id=auth.uid());
create policy seller_reviews_read on public.reviews for select to authenticated using(public.is_seller() and public.owns_product(product_id));
create policy feature_owner_read on public.review_feature_analysis for select to authenticated using(
  public.is_admin() or exists(select 1 from reviews r where r.id=review_id and (r.user_id=auth.uid() or public.owns_product(r.product_id)))
);
create policy decisions_admin_all on public.admin_decisions for all to authenticated using(public.is_admin()) with check(public.is_admin());
create policy decisions_seller_read on public.admin_decisions for select to authenticated using(
  public.is_seller() and exists(select 1 from reviews r where r.id=review_id and public.owns_product(r.product_id))
);
create policy notifications_own_read on public.notifications for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy notifications_own_update on public.notifications for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy audit_admin_read on public.system_audit_logs for select to authenticated using(public.is_admin());
create policy audit_seller_read on public.system_audit_logs for select to authenticated using(actor_id=auth.uid());

drop policy if exists trust_authenticated_read on public.trust_score_history;
create policy trust_scoped_read on public.trust_score_history for select to authenticated using(
  public.is_admin() or public.owns_product(product_id) or exists(select 1 from reviews r where r.product_id=trust_score_history.product_id and r.user_id=auth.uid())
);

-- Backend-only tables deliberately have no client insert/update policies.
