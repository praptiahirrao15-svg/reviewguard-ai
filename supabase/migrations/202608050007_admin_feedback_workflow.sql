-- Phase 1 closed-loop administrator decisions, account actions, and audited classifier settings.
drop policy if exists decisions_admin_all on public.admin_decisions;
create policy decisions_admin_read on public.admin_decisions for select to authenticated using(public.is_admin());
drop policy if exists classification_admin_update on public.classification_settings;

create or replace function public.protect_profile_role() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if auth.role()<>'service_role' and not public.is_admin() and (
    new.role is distinct from old.role or new.account_status is distinct from old.account_status or
    new.credibility_score is distinct from old.credibility_score or new.profile_completion_score is distinct from old.profile_completion_score
  ) then raise exception 'protected profile fields cannot be changed'; end if;
  if auth.role()<>'service_role' and public.is_admin() and new.account_status is distinct from old.account_status then
    insert into public.system_audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),'account_status_changed','profile',new.id,jsonb_build_object('previousStatus',old.account_status,'newStatus',new.account_status));
  end if;
  new.updated_at=now();new.last_active_at=now();return new;
end $$;

create or replace function public.update_classification_settings(
  target_genuine_max numeric,target_suspicious_max numeric,target_rule_weights jsonb
) returns public.classification_settings
language plpgsql security definer set search_path=public as $$
declare result public.classification_settings; weight_total numeric;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target_genuine_max<>trunc(target_genuine_max) or target_suspicious_max<>trunc(target_suspicious_max) or
     target_genuine_max<0 or target_genuine_max>=target_suspicious_max or target_suspicious_max>=100 then
    raise exception 'invalid classification thresholds';
  end if;
  if jsonb_typeof(target_rule_weights)<>'object' then raise exception 'rule weights must be an object'; end if;
  select sum(value::numeric) into weight_total from jsonb_each_text(target_rule_weights)
  where value ~ '^[0-9]+([.][0-9]+)?$';
  if (select count(*) from jsonb_each(target_rule_weights))<>18 or weight_total<>100 then
    raise exception 'rule weights must contain all 18 rules and total 100';
  end if;
  update public.classification_settings set genuine_max_probability=target_genuine_max,
    suspicious_max_probability=target_suspicious_max,likely_fake_min_probability=target_suspicious_max+1,
    rule_weights=target_rule_weights,updated_by=auth.uid(),updated_at=now()
  where id='00000000-0000-4000-8000-000000000001' returning * into result;
  insert into public.system_audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'classification_settings_updated','classification_settings',result.id,
    jsonb_build_object('genuineMaxProbability',target_genuine_max,'suspiciousMaxProbability',target_suspicious_max,'likelyFakeMinProbability',target_suspicious_max+1,'weightTotal',weight_total));
  return result;
end $$;
revoke all on function public.update_classification_settings(numeric,numeric,jsonb) from public;
grant execute on function public.update_classification_settings(numeric,numeric,jsonb) to authenticated;

create or replace function public.admin_set_account_status(target_user_id uuid,target_status text,action_reason text) returns void
language plpgsql security definer set search_path=public as $$
declare reviewed_product uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target_status not in('active','warned','suspended','disabled') then raise exception 'invalid account status'; end if;
  if length(trim(coalesce(action_reason,'')))<5 then raise exception 'an action reason is required'; end if;
  if target_user_id=auth.uid() and target_status in('suspended','disabled') then raise exception 'administrators cannot suspend themselves'; end if;
  update public.profiles set account_status=target_status where id=target_user_id;
  if not found then raise exception 'profile not found'; end if;
  insert into public.system_audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'account_moderation_reason','profile',target_user_id,jsonb_build_object('status',target_status,'reason',left(action_reason,500)));
  insert into public.notifications(user_id,type,title,message,action_url)
  values(target_user_id,'account_status','Account status updated','An administrator changed your account status to '||target_status||'.','/profile');
  perform public.recalculate_reviewer_credibility(target_user_id);
  for reviewed_product in select distinct product_id from public.reviews where user_id=target_user_id loop
    perform public.recalculate_product_trust(reviewed_product);
  end loop;
end $$;
revoke all on function public.admin_set_account_status(uuid,text,text) from public;
grant execute on function public.admin_set_account_status(uuid,text,text) to authenticated;

create or replace function public.record_admin_decision(
  target_review_id uuid,target_decision text,decision_override_reason text default null,
  decision_notes text default null,target_used_for_training boolean default true,hide_review boolean default false
) returns jsonb language plpgsql security definer set search_path=public as $$
declare target_review public.reviews%rowtype; next_status public.moderation_state; decision_id uuid; seller_id_value uuid; trust_result jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target_decision not in('genuine','suspicious','likely_fake','under_review') then raise exception 'invalid final decision'; end if;
  select * into target_review from public.reviews where id=target_review_id for update;
  if not found then raise exception 'review not found'; end if;
  if target_review.model_prediction is null or target_review.model_probability is null then raise exception 'deterministic prediction is required'; end if;
  if target_decision<>target_review.model_prediction and length(trim(coalesce(decision_override_reason,'')))<8 then
    raise exception 'an override reason of at least 8 characters is required';
  end if;
  next_status:=case when hide_review then 'rejected'::public.moderation_state
    when target_decision='genuine' then 'approved'::public.moderation_state
    when target_decision in('suspicious','likely_fake','under_review') then 'flagged'::public.moderation_state end;
  insert into public.admin_decisions(review_id,admin_id,original_prediction,original_probability,final_decision,
    override_reason,notes,model_version,used_for_training,retraining_status)
  values(target_review.id,auth.uid(),target_review.model_prediction,target_review.model_probability,target_decision,
    nullif(trim(decision_override_reason),''),nullif(trim(decision_notes),''),target_review.classifier_model_version,
    target_used_for_training,'not_queued') returning id into decision_id;
  perform set_config('app.moderation_notes',coalesce(decision_notes,''),true);
  update public.reviews set administrator_final_decision=target_decision,administrator_override_reason=nullif(trim(decision_override_reason),''),
    final_label=target_decision,reviewed_by_admin=auth.uid(),reviewed_at=now(),moderation_status=next_status where id=target_review.id;
  insert into public.system_audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'review_final_decision','review',target_review.id,
    jsonb_build_object('originalPrediction',target_review.model_prediction,'finalDecision',target_decision,'hidden',hide_review,'decisionId',decision_id));
  insert into public.notifications(user_id,type,title,message,action_url)
  values(target_review.user_id,'review_decision','Review moderation completed','An administrator recorded a final decision for your review.','/analysis/'||target_review.id);
  select seller_id into seller_id_value from public.products where id=target_review.product_id;
  if seller_id_value is not null then
    insert into public.notifications(user_id,type,title,message,action_url)
    values(seller_id_value,'review_decision','Product review decision','An administrator completed moderation for a review on your product.','/seller/analytics');
  end if;
  perform public.recalculate_reviewer_credibility(target_review.user_id);
  trust_result:=public.recalculate_product_trust(target_review.product_id);
  return jsonb_build_object('decisionId',decision_id,'reviewId',target_review.id,'finalDecision',target_decision,
    'moderationStatus',next_status,'trust',trust_result);
end $$;
revoke all on function public.record_admin_decision(uuid,text,text,text,boolean,boolean) from public;
grant execute on function public.record_admin_decision(uuid,text,text,text,boolean,boolean) to authenticated;

-- Preserve the legacy quick-moderation RPC without relying on the logging trigger for recalculation.
create or replace function public.moderate_review(target_review_id uuid,target_status text,moderation_notes text default null)
returns void language plpgsql security definer set search_path=public as $$
declare product_value uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if target_status not in('pending','approved','flagged','rejected') then raise exception 'invalid status'; end if;
  perform set_config('app.moderation_notes',coalesce(moderation_notes,''),true);
  update public.reviews set moderation_status=target_status::public.moderation_state where id=target_review_id returning product_id into product_value;
  if product_value is not null then perform public.recalculate_product_trust(product_value); end if;
end $$;
