-- Phase 1 deterministic-analysis integrity and conservative per-user rate limits.
alter table public.classification_settings drop constraint if exists classification_threshold_order;
alter table public.classification_settings add constraint classification_threshold_order check(
  genuine_max_probability=trunc(genuine_max_probability) and
  suspicious_max_probability=trunc(suspicious_max_probability) and
  likely_fake_min_probability=trunc(likely_fake_min_probability) and
  genuine_max_probability < suspicious_max_probability and
  likely_fake_min_probability = suspicious_max_probability + 1
);

create or replace function public.prepare_review() returns trigger
language plpgsql security definer set search_path=public as $$
declare limiter public.review_rate_limits%rowtype;
begin
  if auth.role() <> 'service_role' then
    if new.user_id is distinct from auth.uid() then raise exception 'invalid review owner'; end if;
    insert into public.review_rate_limits(user_id) values(new.user_id) on conflict(user_id) do nothing;
    select * into limiter from public.review_rate_limits where user_id=new.user_id for update;
    if limiter.window_started_at <= now()-interval '1 hour' then
      update public.review_rate_limits set window_started_at=now(),submission_count=1,analysis_count=0,updated_at=now() where user_id=new.user_id;
    else
      if limiter.submission_count >= 5 then raise exception 'review submission rate limit exceeded'; end if;
      update public.review_rate_limits set submission_count=submission_count+1,updated_at=now() where user_id=new.user_id;
    end if;
  end if;
  new.ai_label=null;new.fake_probability=null;new.authenticity_score=null;new.confidence_score=null;
  new.sentiment=null;new.explanation_summary=null;new.detected_signals='[]';new.highlighted_phrases='[]';
  new.model_name=null;new.analysed_at=null;new.analyzed_at=null;new.analysis_error=null;
  new.analysis_status='processing';new.moderation_status='pending';new.model_prediction=null;
  new.model_probability=null;new.model_confidence=null;new.rule_score=null;new.text_risk_score=null;
  new.behaviour_risk_score=null;new.similarity_risk_score=null;new.product_anomaly_score=null;
  new.groq_explanation=null;new.explanation_status='not_started';new.classifier_model_version=null;
  new.prediction_created_at=null;new.administrator_final_decision=null;new.administrator_override_reason=null;
  new.final_label=null;new.reviewed_by_admin=null;new.reviewed_at=null;
  select p.id is not null into new.is_verified_purchase from public.purchases p
  where p.id=new.purchase_id and p.user_id=new.user_id and p.product_id=new.product_id and p.status='completed';
  return new;
end $$;

create or replace function public.consume_analysis_rate_limit(target_user_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare limiter public.review_rate_limits%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'forbidden'; end if;
  insert into public.review_rate_limits(user_id) values(target_user_id) on conflict(user_id) do nothing;
  select * into limiter from public.review_rate_limits where user_id=target_user_id for update;
  if limiter.window_started_at <= now()-interval '1 hour' then
    update public.review_rate_limits set window_started_at=now(),submission_count=0,analysis_count=1,updated_at=now() where user_id=target_user_id;
  else
    if limiter.analysis_count >= 10 then raise exception 'review analysis rate limit exceeded'; end if;
    update public.review_rate_limits set analysis_count=analysis_count+1,updated_at=now() where user_id=target_user_id;
  end if;
end $$;
revoke all on function public.consume_analysis_rate_limit(uuid) from public,anon,authenticated;
grant execute on function public.consume_analysis_rate_limit(uuid) to service_role;

-- Ensure an edited review cannot retain feature rows calculated from old content.
create or replace function public.protect_review_analysis() returns trigger
language plpgsql security definer set search_path=public as $$
declare privileged boolean := auth.role() = 'service_role' or public.is_admin();
begin
  if not privileged then
    if new.user_id is distinct from old.user_id or new.product_id is distinct from old.product_id or
       new.purchase_id is distinct from old.purchase_id or new.is_verified_purchase is distinct from old.is_verified_purchase or
       new.moderation_status is distinct from old.moderation_status or
       new.administrator_final_decision is distinct from old.administrator_final_decision or
       new.administrator_override_reason is distinct from old.administrator_override_reason or
       new.final_label is distinct from old.final_label or new.reviewed_by_admin is distinct from old.reviewed_by_admin or
       new.reviewed_at is distinct from old.reviewed_at then raise exception 'protected review fields cannot be changed'; end if;
    if new.title is distinct from old.title or new.review_text is distinct from old.review_text or new.rating is distinct from old.rating then
      delete from public.review_feature_analysis where review_id=old.id;
      new.ai_label=null;new.fake_probability=null;new.authenticity_score=null;new.confidence_score=null;
      new.sentiment=null;new.explanation_summary=null;new.detected_signals='[]';new.highlighted_phrases='[]';new.model_name=null;
      new.analysed_at=null;new.analyzed_at=null;new.analysis_error=null;new.analysis_status='not_started';
      new.model_prediction=null;new.model_probability=null;new.model_confidence=null;new.rule_score=null;
      new.text_risk_score=null;new.behaviour_risk_score=null;new.similarity_risk_score=null;new.product_anomaly_score=null;
      new.groq_explanation=null;new.explanation_status='not_started';new.classifier_model_version=null;new.prediction_created_at=null;
    elsif row(new.ai_label,new.fake_probability,new.authenticity_score,new.confidence_score,new.sentiment,
      new.explanation_summary,new.detected_signals,new.highlighted_phrases,new.model_name,new.analysed_at,new.analyzed_at,
      new.analysis_status,new.analysis_error,new.model_prediction,new.model_probability,new.model_confidence,new.rule_score,
      new.text_risk_score,new.behaviour_risk_score,new.similarity_risk_score,new.product_anomaly_score,new.groq_explanation,
      new.explanation_status,new.classifier_model_version,new.prediction_created_at)
      is distinct from row(old.ai_label,old.fake_probability,old.authenticity_score,old.confidence_score,old.sentiment,
      old.explanation_summary,old.detected_signals,old.highlighted_phrases,old.model_name,old.analysed_at,old.analyzed_at,
      old.analysis_status,old.analysis_error,old.model_prediction,old.model_probability,old.model_confidence,old.rule_score,
      old.text_risk_score,old.behaviour_risk_score,old.similarity_risk_score,old.product_anomaly_score,old.groq_explanation,
      old.explanation_status,old.classifier_model_version,old.prediction_created_at) then
      raise exception 'analysis fields cannot be changed';
    end if;
  end if;
  new.updated_at=now();return new;
end $$;
