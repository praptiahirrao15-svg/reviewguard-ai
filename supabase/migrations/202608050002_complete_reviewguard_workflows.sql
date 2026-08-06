-- Additive completion migration. Existing rows and legacy compatibility columns are preserved.
alter table public.products add column if not exists category text;
alter table public.products add column if not exists likely_fake_reviews integer not null default 0;
update public.products p set category = c.name from public.categories c
where p.category_id = c.id and p.category is null;
update public.products set likely_fake_reviews = fake_reviews where likely_fake_reviews = 0;

alter table public.reviews add column if not exists analysis_status text not null default 'not_started';
alter table public.reviews add column if not exists analysis_error text;
alter table public.reviews add column if not exists analyzed_at timestamptz;
update public.reviews set analyzed_at = analysed_at where analyzed_at is null and analysed_at is not null;
alter table public.reviews drop constraint if exists reviews_analysis_status_check;
alter table public.reviews add constraint reviews_analysis_status_check
  check (analysis_status in ('not_started','processing','completed','failed'));

alter table public.trust_score_history add column if not exists moderation_component numeric(5,2) not null default 0;
alter table public.email_alerts add column if not exists product_id uuid references public.products(id) on delete set null;

create index if not exists reviews_analysis_status_idx on public.reviews(analysis_status);
create index if not exists reviews_moderation_analysis_idx on public.reviews(moderation_status, analysis_status);
create index if not exists email_alerts_product_created_idx on public.email_alerts(product_id, created_at desc);
create index if not exists moderation_logs_review_created_idx on public.moderation_logs(review_id, created_at desc);

drop policy if exists reviews_owner_update on public.reviews;
create policy reviews_owner_update on public.reviews for update to authenticated
  using(user_id=auth.uid() and moderation_status='pending')
  with check(user_id=auth.uid() and moderation_status='pending');
drop policy if exists reviews_owner_delete on public.reviews;
create policy reviews_owner_delete on public.reviews for delete to authenticated
  using(user_id=auth.uid() and moderation_status='pending');

create or replace function public.prepare_review() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if new.user_id <> auth.uid() then raise exception 'invalid review owner'; end if;
  new.ai_label = null; new.fake_probability = null; new.authenticity_score = null;
  new.confidence_score = null; new.sentiment = null; new.explanation_summary = null;
  new.detected_signals = '[]'; new.highlighted_phrases = '[]'; new.model_name = null;
  new.analysed_at = null; new.analyzed_at = null; new.analysis_error = null;
  new.analysis_status = 'processing'; new.moderation_status = 'pending';
  select p.id is not null into new.is_verified_purchase from purchases p
  where p.id = new.purchase_id and p.user_id = new.user_id
    and p.product_id = new.product_id and p.status = 'completed';
  return new;
end $$;

create or replace function public.protect_review_analysis() returns trigger
language plpgsql security definer set search_path=public as $$
declare privileged boolean := auth.role() = 'service_role' or public.is_admin();
begin
  if not privileged then
    if new.user_id <> old.user_id or new.product_id <> old.product_id or
       new.purchase_id is distinct from old.purchase_id or
       new.is_verified_purchase <> old.is_verified_purchase or
       new.moderation_status <> old.moderation_status then
      raise exception 'protected review fields cannot be changed';
    end if;
    if new.title is distinct from old.title or new.review_text is distinct from old.review_text or
       new.rating is distinct from old.rating then
      new.ai_label = null; new.fake_probability = null; new.authenticity_score = null;
      new.confidence_score = null; new.sentiment = null; new.explanation_summary = null;
      new.detected_signals = '[]'; new.highlighted_phrases = '[]'; new.model_name = null;
      new.analysed_at = null; new.analyzed_at = null; new.analysis_error = null;
      new.analysis_status = 'not_started';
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
       new.analysis_error is distinct from old.analysis_error then
      raise exception 'AI analysis fields cannot be changed';
    end if;
  end if;
  new.updated_at = now(); return new;
end $$;

create or replace function public.recalculate_product_trust(target_product_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  review_count integer; authenticity numeric; verified numeric; consistency numeric;
  volume numeric; moderation numeric; likely_ratio numeric; suspicious_ratio numeric;
  duplicate_count integer; burst_count integer; five_star_ratio numeric; unverified_ratio numeric;
  penalty numeric; final_score numeric; level text; average_rating_value numeric;
begin
  if auth.role() <> 'service_role' and not public.is_admin() then raise exception 'forbidden'; end if;
  select count(*), coalesce(avg(coalesce(authenticity_score,50)),50),
    coalesce(avg(case when is_verified_purchase then 100 else 0 end),0),
    greatest(25, least(100, 100 - coalesce(stddev_pop(rating),2) * 20)),
    coalesce(avg(rating),0),
    coalesce(avg(case when moderation_status <> 'pending' then 100 else 0 end),0),
    coalesce(avg(case when ai_label='likely_fake' then 1 else 0 end),0),
    coalesce(avg(case when ai_label='suspicious' then 1 else 0 end),0),
    coalesce(avg(case when rating=5 then 1 else 0 end),0),
    coalesce(avg(case when not is_verified_purchase then 1 else 0 end),0)
  into review_count, authenticity, verified, consistency, average_rating_value, moderation,
       likely_ratio, suspicious_ratio, five_star_ratio, unverified_ratio
  from public.reviews where product_id=target_product_id
    and analysis_status='completed' and moderation_status <> 'rejected';
  volume := least(100, 20 + 80 * (1 - exp(-review_count::numeric / 25)));
  select greatest(count(*) - count(distinct lower(trim(review_text))),0) into duplicate_count
  from public.reviews where product_id=target_product_id and analysis_status='completed';
  select greatest(count(*)-3,0) into burst_count from public.reviews
  where product_id=target_product_id and created_at >= now()-interval '1 hour';
  penalty := least(20, likely_ratio*10 + suspicious_ratio*5 + least(duplicate_count*2,4) +
    least(burst_count,3) + case when five_star_ratio>.8 then 2 else 0 end +
    case when unverified_ratio>.8 then 2 else 0 end);
  final_score := greatest(0, least(100, authenticity*.50 + verified*.20 + consistency*.15 +
    volume*.10 + moderation*.05 - penalty));
  level := case when final_score>=80 then 'Highly Trusted' when final_score>=60 then 'Trusted'
    when final_score>=40 then 'Moderate Risk' when final_score>=20 then 'Low Trust' else 'High Risk' end;
  update public.products set average_rating=round(average_rating_value,2), trust_score=round(final_score,2),
    trust_level=level, total_reviews=(select count(*) from public.reviews where product_id=target_product_id),
    genuine_reviews=(select count(*) from public.reviews where product_id=target_product_id and ai_label='genuine'),
    suspicious_reviews=(select count(*) from public.reviews where product_id=target_product_id and ai_label='suspicious'),
    fake_reviews=(select count(*) from public.reviews where product_id=target_product_id and ai_label='likely_fake'),
    likely_fake_reviews=(select count(*) from public.reviews where product_id=target_product_id and ai_label='likely_fake'),
    updated_at=now() where id=target_product_id;
  insert into public.trust_score_history(product_id,trust_score,authenticity_component,
    verified_purchase_component,rating_consistency_component,review_volume_component,
    moderation_component,suspicious_activity_penalty)
  values(target_product_id,round(final_score,2),round(authenticity,2),round(verified,2),
    round(consistency,2),round(volume,2),round(moderation,2),round(penalty,2));
  return jsonb_build_object('score',round(final_score,2),'level',level,'authenticity',round(authenticity,2),
    'verified',round(verified,2),'ratingConsistency',round(consistency,2),'reviewVolume',round(volume,2),
    'moderation',round(moderation,2),'penalty',round(penalty,2));
end $$;
revoke all on function public.recalculate_product_trust(uuid) from public;
grant execute on function public.recalculate_product_trust(uuid) to authenticated, service_role;

create or replace function public.log_moderation_change() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if new.moderation_status <> old.moderation_status and public.is_admin() then
    insert into moderation_logs(review_id,admin_id,previous_status,new_status,notes)
    values(new.id,auth.uid(),old.moderation_status::text,new.moderation_status::text,
      nullif(current_setting('app.moderation_notes',true),''));
    perform public.recalculate_product_trust(new.product_id);
  end if; return new;
end $$;

create or replace function public.moderate_review(target_review_id uuid, target_status text, moderation_notes text default null)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target_status not in ('pending','approved','flagged','rejected') then raise exception 'invalid status'; end if;
  perform set_config('app.moderation_notes',coalesce(moderation_notes,''),true);
  update public.reviews set moderation_status=target_status::public.moderation_state where id=target_review_id;
end $$;
revoke all on function public.moderate_review(uuid,text,text) from public;
grant execute on function public.moderate_review(uuid,text,text) to authenticated;

drop policy if exists trust_public_read on public.trust_score_history;
create policy trust_authenticated_read on public.trust_score_history for select to authenticated using(true);

-- Backfill profiles for Auth users created before the original trigger existed.
insert into public.profiles(id,full_name,email)
select id,coalesce(nullif(raw_user_meta_data->>'full_name',''),'Customer'),coalesce(email,'')
from auth.users on conflict(id) do nothing;
