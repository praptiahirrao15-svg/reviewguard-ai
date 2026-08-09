-- Phase 2 Milestone 1: indexed deterministic similarity and anomaly evidence.
create extension if not exists pg_trgm;

alter table public.reviews add column if not exists normalized_review_text text;
alter table public.reviews add column if not exists review_text_hash text;
alter table public.reviews add column if not exists similarity_checked_at timestamptz;
alter table public.reviews add column if not exists duplicate_cluster_id uuid;

create or replace function public.normalize_review_text(input_text text) returns text
language sql immutable parallel safe set search_path=public as $$
  select trim(regexp_replace(
    regexp_replace(
      regexp_replace(
        translate(lower(coalesce(input_text,'')), '“”‘’—–…', '""''''--.'),
        '(https?://|www[.])[^[:space:]]+', ' ', 'gi'),
      '([!?.,])\1+', '\1', 'g'),
    '[[:space:]]+', ' ', 'g'))
$$;

create or replace function public.maintain_review_comparison_fields() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  new.normalized_review_text:=public.normalize_review_text(new.review_text);
  new.review_text_hash:=encode(extensions.digest(new.normalized_review_text,'sha256'),'hex');
  if tg_op='UPDATE' and new.review_text is distinct from old.review_text then
    new.similarity_checked_at:=null;
    new.duplicate_cluster_id:=null;
  end if;
  return new;
end $$;

drop trigger if exists maintain_review_comparison_fields on public.reviews;
create trigger maintain_review_comparison_fields before insert or update of review_text on public.reviews
for each row execute function public.maintain_review_comparison_fields();

update public.reviews set review_text=review_text
where normalized_review_text is null or review_text_hash is null;

create table if not exists public.review_similarity_matches(
  id uuid primary key default gen_random_uuid(),
  source_review_id uuid not null references public.reviews(id) on delete cascade,
  matched_review_id uuid not null references public.reviews(id) on delete cascade,
  similarity_score numeric(5,2) not null check(similarity_score between 0 and 100),
  match_type text not null check(match_type in('exact','near_duplicate','templated','cross_product_duplicate')),
  matching_evidence jsonb not null default '{}',
  model_version text not null,
  created_at timestamptz not null default now(),
  constraint similarity_distinct_reviews check(source_review_id<>matched_review_id),
  constraint similarity_consistent_pair check(source_review_id<matched_review_id),
  constraint similarity_unique_pair unique(source_review_id,matched_review_id)
);

create table if not exists public.review_anomaly_snapshots(
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null unique references public.reviews(id) on delete cascade,
  reviewer_reviews_last_hour integer not null default 0 check(reviewer_reviews_last_hour>=0),
  reviewer_reviews_last_day integer not null default 0 check(reviewer_reviews_last_day>=0),
  reviewer_extreme_rating_ratio numeric(5,2) not null default 0 check(reviewer_extreme_rating_ratio between 0 and 100),
  reviewer_unverified_ratio numeric(5,2) not null default 0 check(reviewer_unverified_ratio between 0 and 100),
  reviewer_cross_product_duplicate_count integer not null default 0 check(reviewer_cross_product_duplicate_count>=0),
  product_reviews_last_hour integer not null default 0 check(product_reviews_last_hour>=0),
  product_reviews_last_day integer not null default 0 check(product_reviews_last_day>=0),
  product_recent_five_star_ratio numeric(5,2) not null default 0 check(product_recent_five_star_ratio between 0 and 100),
  product_recent_one_star_ratio numeric(5,2) not null default 0 check(product_recent_one_star_ratio between 0 and 100),
  product_verified_ratio numeric(5,2) not null default 0 check(product_verified_ratio between 0 and 100),
  product_rating_shift numeric(5,2) not null default 0 check(product_rating_shift between -4 and 4),
  maximum_similarity_score numeric(5,2) not null default 0 check(maximum_similarity_score between 0 and 100),
  anomaly_score numeric(5,2) not null default 0 check(anomaly_score between 0 and 100),
  anomaly_signals jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.classification_settings add column if not exists exact_similarity_threshold numeric(5,2) not null default 100 check(exact_similarity_threshold=100);
alter table public.classification_settings add column if not exists near_duplicate_threshold numeric(5,2) not null default 85 check(near_duplicate_threshold between 70 and 99);
alter table public.classification_settings add column if not exists templated_similarity_threshold numeric(5,2) not null default 70 check(templated_similarity_threshold between 1 and 84);
alter table public.classification_settings add column if not exists similarity_candidate_limit integer not null default 60 check(similarity_candidate_limit between 10 and 200);
alter table public.classification_settings add column if not exists similarity_match_limit integer not null default 10 check(similarity_match_limit between 1 and 25);
alter table public.classification_settings add column if not exists similarity_window_days integer not null default 30 check(similarity_window_days between 1 and 365);
alter table public.classification_settings add constraint classification_similarity_threshold_order
  check(templated_similarity_threshold<near_duplicate_threshold and near_duplicate_threshold<exact_similarity_threshold);

update public.classification_settings set rule_weights=rule_weights ||
  '{"promotionalLanguage":6,"genericLanguage":4,"crossProductDuplicates":6,"duplicateSimilarity":8,"productBurst":8,"ratingManipulation":6,"abnormalVerifiedRatio":6}'::jsonb,
  updated_at=now();

create index if not exists reviews_normalized_trgm_idx on public.reviews using gin(normalized_review_text gin_trgm_ops);
create index if not exists reviews_text_hash_idx on public.reviews(review_text_hash) where review_text_hash is not null;
create index if not exists reviews_product_created_phase2_idx on public.reviews(product_id,created_at desc);
create index if not exists reviews_user_created_phase2_idx on public.reviews(user_id,created_at desc);
create index if not exists similarity_source_score_idx on public.review_similarity_matches(source_review_id,similarity_score desc);
create index if not exists similarity_matched_score_idx on public.review_similarity_matches(matched_review_id,similarity_score desc);
create index if not exists anomaly_score_updated_idx on public.review_anomaly_snapshots(anomaly_score desc,updated_at desc);

create or replace function public.invalidate_review_similarity_evidence() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  delete from public.review_similarity_matches where source_review_id=new.id or matched_review_id=new.id;
  delete from public.review_anomaly_snapshots where review_id=new.id;
  return new;
end $$;
drop trigger if exists invalidate_review_similarity_evidence on public.reviews;
create trigger invalidate_review_similarity_evidence after update of review_text on public.reviews
for each row when(new.review_text is distinct from old.review_text)
execute function public.invalidate_review_similarity_evidence();

create or replace function public.get_review_similarity_candidates(
  target_review_id uuid, candidate_window_days integer default 30, candidate_limit integer default 60
) returns table(
  review_id uuid, product_id uuid, user_id uuid, normalized_text text,
  similarity_score numeric, same_product boolean, same_reviewer boolean
) language plpgsql security definer set search_path=public as $$
begin
  if auth.role()<>'service_role' then raise exception 'forbidden'; end if;
  return query
  select r.id,r.product_id,r.user_id,r.normalized_review_text,
    round(case when r.review_text_hash=t.review_text_hash then 100
      else similarity(r.normalized_review_text,t.normalized_review_text)*100 end::numeric,2),
    r.product_id=t.product_id,r.user_id=t.user_id
  from public.reviews t join public.reviews r on r.id<>t.id
  where t.id=target_review_id and r.normalized_review_text<>'' and (
    r.review_text_hash=t.review_text_hash or r.product_id=t.product_id or r.user_id=t.user_id or
    (r.created_at between t.created_at-make_interval(days=>least(greatest(candidate_window_days,1),365))
      and t.created_at+make_interval(days=>least(greatest(candidate_window_days,1),365))
      and r.normalized_review_text % t.normalized_review_text)
  )
  order by (r.review_text_hash=t.review_text_hash) desc,
    similarity(r.normalized_review_text,t.normalized_review_text) desc,r.created_at desc
  limit least(greatest(candidate_limit,1),200);
end $$;
revoke all on function public.get_review_similarity_candidates(uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.get_review_similarity_candidates(uuid,integer,integer) to service_role;

alter table public.review_similarity_matches enable row level security;
alter table public.review_anomaly_snapshots enable row level security;

create policy similarity_scoped_read on public.review_similarity_matches for select to authenticated using(
  public.is_admin() or exists(
    select 1 from public.reviews r where r.id in(source_review_id,matched_review_id)
    and (r.user_id=auth.uid() or public.owns_product(r.product_id))
  )
);
create policy anomaly_scoped_read on public.review_anomaly_snapshots for select to authenticated using(
  public.is_admin() or exists(
    select 1 from public.reviews r where r.id=review_id
    and (r.user_id=auth.uid() or public.owns_product(r.product_id))
  )
);

-- No browser insert/update/delete policies are created. Writes remain service-role only.
