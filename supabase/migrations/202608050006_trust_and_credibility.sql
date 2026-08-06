-- Phase 1 deterministic reviewer credibility, seller reliability, and exact six-component product trust.
create or replace function public.recalculate_reviewer_credibility(target_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  target_profile public.profiles%rowtype; review_count integer; recent_count integer; diverse_products integer;
  verified_score numeric; genuine_score numeric; confirmed_fake_score numeric; account_age_score numeric;
  frequency_score numeric; diversity_score numeric; report_score numeric:=50; helpfulness_score numeric:=50;
  final_score numeric;
begin
  if auth.role()<>'service_role' and not public.is_admin() then raise exception 'forbidden'; end if;
  select * into target_profile from public.profiles where id=target_user_id;
  if not found then raise exception 'profile not found'; end if;
  select count(*),count(*) filter(where created_at>=now()-interval '24 hours'),count(distinct product_id),
    case when count(*)=0 then 50 else avg(case when is_verified_purchase then 100 else 0 end) end,
    case when count(*) filter(where coalesce(final_label,model_prediction,ai_label::text) is not null)=0 then 50
      else avg(case coalesce(final_label,model_prediction,ai_label::text) when 'genuine' then 100 when 'suspicious' then 50 when 'under_review' then 50 else 0 end)
      filter(where coalesce(final_label,model_prediction,ai_label::text) is not null) end,
    case when count(*) filter(where final_label is not null)=0 then 50
      else 100-avg(case when final_label='likely_fake' then 100 else 0 end) filter(where final_label is not null) end
  into review_count,recent_count,diverse_products,verified_score,genuine_score,confirmed_fake_score
  from public.reviews where user_id=target_user_id and moderation_status<>'rejected';
  account_age_score:=least(100,greatest(0,30+extract(epoch from(now()-target_profile.created_at))/86400/180*70));
  frequency_score:=case when recent_count<=3 then 100 when recent_count<=6 then 75 when recent_count<=10 then 40 else 0 end;
  diversity_score:=case when review_count=0 then 50 else least(100,40+diverse_products::numeric/review_count*60) end;
  -- Reports and helpfulness are not in Phase 1 schema, so both receive documented neutral values.
  final_score:=account_age_score*.15+verified_score*.15+genuine_score*.20+frequency_score*.10+
    report_score*.10+confirmed_fake_score*.15+diversity_score*.05+helpfulness_score*.05+
    target_profile.profile_completion_score*.05;
  if target_profile.account_status='warned' then final_score:=final_score-15;
  elsif target_profile.account_status='suspended' then final_score:=least(20,final_score);
  elsif target_profile.account_status='disabled' then final_score:=0; end if;
  final_score:=greatest(0,least(100,final_score));
  update public.profiles set credibility_score=round(final_score,2),updated_at=now() where id=target_user_id;
  return jsonb_build_object('score',round(final_score,2),'accountAge',round(account_age_score,2),
    'verifiedPurchases',round(verified_score,2),'genuineHistory',round(genuine_score,2),
    'reviewFrequency',round(frequency_score,2),'reportHistory',report_score,'confirmedFake',round(confirmed_fake_score,2),
    'productDiversity',round(diversity_score,2),'helpfulness',helpfulness_score,
    'profileCompletion',target_profile.profile_completion_score);
end $$;
revoke all on function public.recalculate_reviewer_credibility(uuid) from public,anon,authenticated;
grant execute on function public.recalculate_reviewer_credibility(uuid) to service_role;

create or replace function public.recalculate_seller_reliability(target_seller_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  seller public.profiles%rowtype; product_count integer; review_count integer; decision_count integer;
  account_score numeric; product_trust_score numeric; complaint_score numeric:=50; confirmed_fake_score numeric;
  completeness_score numeric; age_score numeric; moderation_score numeric; final_score numeric;
begin
  if auth.role()<>'service_role' and not public.is_admin() then raise exception 'forbidden'; end if;
  select * into seller from public.profiles where id=target_seller_id and role::text='seller';
  if not found then return jsonb_build_object('score',50,'reason','No assigned seller'); end if;
  account_score:=case seller.account_status when 'active' then 100 when 'warned' then 60 when 'suspended' then 10 else 0 end;
  select count(*),coalesce(avg(trust_score),50),coalesce(avg(
    ((case when name<>'' then 1 else 0 end)+(case when brand<>'' then 1 else 0 end)+
     (case when description<>'' then 1 else 0 end)+(case when image_url<>'' then 1 else 0 end)+
     (case when category is not null and category<>'' then 1 else 0 end)+(case when price>=0 then 1 else 0 end))::numeric/6*100),50)
  into product_count,product_trust_score,completeness_score from public.products where seller_id=target_seller_id;
  select count(*),count(*) filter(where r.final_label is not null),
    case when count(*) filter(where r.final_label is not null)=0 then 50
      else 100-avg(case when r.final_label='likely_fake' then 100 else 0 end) filter(where r.final_label is not null) end,
    case when count(*) filter(where r.final_label is not null)=0 then 50
      else avg(case r.final_label when 'genuine' then 100 when 'suspicious' then 50 when 'under_review' then 50 else 0 end)
      filter(where r.final_label is not null) end
  into review_count,decision_count,confirmed_fake_score,moderation_score
  from public.reviews r join public.products p on p.id=r.product_id where p.seller_id=target_seller_id;
  age_score:=least(100,40+extract(epoch from(now()-seller.created_at))/86400/365*60);
  if product_count=0 and review_count=0 then final_score:=50;
  else
    final_score:=account_score*.20+product_trust_score*.25+complaint_score*.10+confirmed_fake_score*.15+
      completeness_score*.10+age_score*.10+moderation_score*.10;
  end if;
  final_score:=greatest(0,least(100,final_score));
  update public.products set seller_reliability_score=round(final_score,2) where seller_id=target_seller_id;
  return jsonb_build_object('score',round(final_score,2),'accountStatus',account_score,
    'productTrust',round(product_trust_score,2),'complaintHistory',complaint_score,
    'confirmedFakeHistory',round(confirmed_fake_score,2),'productCompleteness',round(completeness_score,2),
    'sellerAge',round(age_score,2),'moderationHistory',round(moderation_score,2),'decisionCount',decision_count);
end $$;
revoke all on function public.recalculate_seller_reliability(uuid) from public,anon,authenticated;
grant execute on function public.recalculate_seller_reliability(uuid) to service_role;

create or replace function public.recalculate_product_trust(target_product_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  review_count integer; seller_id_value uuid; average_rating_value numeric;
  verified_score numeric; genuine_score numeric; distribution_score numeric; alignment_score numeric;
  recent_average numeric; historical_average numeric; recency_score numeric; consistency_score numeric;
  credibility_score numeric; quality_score numeric; seller_score numeric:=50; final_score numeric; level text;
begin
  if auth.role()<>'service_role' and not public.is_admin() then raise exception 'forbidden'; end if;
  select seller_id into seller_id_value from public.products where id=target_product_id;
  if not found then raise exception 'product not found'; end if;
  if seller_id_value is not null then
    seller_score:=coalesce((public.recalculate_seller_reliability(seller_id_value)->>'score')::numeric,50);
  end if;
  select count(*),coalesce(avg(r.rating),0),
    case when count(*)=0 then 50 else avg(case when r.is_verified_purchase then 100 else 0 end) end,
    case when count(*)=0 then 50 else avg(case coalesce(r.final_label,r.model_prediction,r.ai_label::text)
      when 'genuine' then 100 when 'suspicious' then 50 when 'under_review' then 50 else 0 end) end,
    case when count(*)=0 then 50 else greatest(60,least(100,100-coalesce(stddev_pop(r.rating),0)*15)) end,
    case when count(f.review_id)=0 then 75 else 100-avg(f.rating_sentiment_mismatch_score) end,
    avg(r.rating) filter(where r.created_at>=now()-interval '7 days'),
    avg(r.rating) filter(where r.created_at<now()-interval '7 days'),
    case when count(*)=0 then 50 else coalesce(avg(pr.credibility_score),50) end,
    case when count(f.review_id)=0 then 50 else avg(
      f.product_relevance_score*.35+(100-f.generic_language_score)*.25+
      (100-(f.repetition_score+f.capitalization_score+f.punctuation_score+f.spam_link_score+f.review_length_score)/5)*.25+50*.15) end
  into review_count,average_rating_value,verified_score,genuine_score,distribution_score,alignment_score,
    recent_average,historical_average,credibility_score,quality_score
  from public.reviews r left join public.profiles pr on pr.id=r.user_id
  left join public.review_feature_analysis f on f.review_id=r.id
  where r.product_id=target_product_id and r.analysis_status='completed' and r.moderation_status<>'rejected'
    and r.model_prediction is not null;
  if review_count=0 then
    verified_score:=50;genuine_score:=50;distribution_score:=50;alignment_score:=50;
    recency_score:=50;consistency_score:=50;credibility_score:=50;quality_score:=50;
  else
    recency_score:=case when recent_average is null or historical_average is null then 75
      else greatest(50,100-abs(recent_average-historical_average)*12.5) end;
    consistency_score:=distribution_score*.60+alignment_score*.25+recency_score*.15;
  end if;
  verified_score:=greatest(0,least(100,verified_score));genuine_score:=greatest(0,least(100,genuine_score));
  consistency_score:=greatest(0,least(100,consistency_score));credibility_score:=greatest(0,least(100,credibility_score));
  quality_score:=greatest(0,least(100,quality_score));seller_score:=greatest(0,least(100,seller_score));
  final_score:=verified_score*.25+genuine_score*.25+consistency_score*.15+credibility_score*.15+quality_score*.10+seller_score*.10;
  final_score:=greatest(0,least(100,final_score));
  level:=case when final_score>=80 then 'Highly Trusted' when final_score>=60 then 'Trusted'
    when final_score>=40 then 'Moderate Risk' when final_score>=20 then 'Suspicious' else 'High Risk' end;
  update public.products set average_rating=round(average_rating_value,2),trust_score=round(final_score,2),trust_level=level,
    total_reviews=(select count(*) from public.reviews where product_id=target_product_id),
    genuine_reviews=(select count(*) from public.reviews where product_id=target_product_id and coalesce(final_label,model_prediction,ai_label::text)='genuine'),
    suspicious_reviews=(select count(*) from public.reviews where product_id=target_product_id and coalesce(final_label,model_prediction,ai_label::text) in('suspicious','under_review')),
    fake_reviews=(select count(*) from public.reviews where product_id=target_product_id and coalesce(final_label,model_prediction,ai_label::text)='likely_fake'),
    likely_fake_reviews=(select count(*) from public.reviews where product_id=target_product_id and coalesce(final_label,model_prediction,ai_label::text)='likely_fake'),
    seller_reliability_score=round(seller_score,2),updated_at=now() where id=target_product_id;
  insert into public.trust_score_history(product_id,trust_score,authenticity_component,verified_purchase_component,
    rating_consistency_component,review_volume_component,moderation_component,suspicious_activity_penalty,
    verified_purchase_score,genuine_review_score,reviewer_credibility_component,review_quality_component,seller_reliability_component)
  values(target_product_id,round(final_score,2),round(genuine_score,2),round(verified_score,2),
    round(consistency_score,2),round(quality_score,2),round(credibility_score,2),0,
    round(verified_score,2),round(genuine_score,2),round(credibility_score,2),round(quality_score,2),round(seller_score,2));
  return jsonb_build_object('score',round(final_score,2),'level',level,
    'verifiedPurchaseScore',round(verified_score,2),'genuineReviewScore',round(genuine_score,2),
    'ratingConsistencyScore',round(consistency_score,2),'reviewerCredibilityScore',round(credibility_score,2),
    'reviewQualityScore',round(quality_score,2),'sellerReliabilityScore',round(seller_score,2),'reviewCount',review_count);
end $$;
revoke all on function public.recalculate_product_trust(uuid) from public;
grant execute on function public.recalculate_product_trust(uuid) to authenticated,service_role;
