-- Phase 1 acceptance blocker: an absent purchase must deterministically produce false,
-- not NULL, for the NOT NULL is_verified_purchase column.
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
  new.is_verified_purchase=exists(
    select 1 from public.purchases p
    where p.id=new.purchase_id and p.user_id=new.user_id
      and p.product_id=new.product_id and p.status='completed'
  );
  return new;
end $$;
