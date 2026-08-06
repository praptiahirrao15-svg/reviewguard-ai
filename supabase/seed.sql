-- Fictional local demonstration data. No Auth users or passwords are created here.
insert into public.categories(id,name,description) values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','Electronics','Thoughtful technology for work and home'),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','Home & Kitchen','Useful everyday home goods'),
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3','Outdoor & Fitness','Equipment for movement and travel') on conflict do nothing;

insert into public.products(id,category_id,name,slug,description,price,image_url,brand,is_active,average_rating,trust_score,trust_level,total_reviews,genuine_reviews,suspicious_reviews,fake_reviews,likely_fake_reviews) values
('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','Auralis Studio Headphones','auralis-studio-headphones','Wireless headphones with adaptive noise cancellation.',189,'https://images.unsplash.com/photo-1505740420928-5e560c06d30e','Auralis',true,4.6,87,'Highly Trusted',3,3,0,0,0),
('22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','BrewCraft Precision Kettle','brewcraft-kettle','Temperature-controlled gooseneck kettle.',84,'https://images.unsplash.com/photo-1563822249366-3efb23b8e0c9','BrewCraft',true,4.3,76,'Trusted',3,2,1,0,0),
('33333333-3333-4333-8333-333333333333','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3','Vela Fitness Watch','vela-fitness-watch','GPS watch with heart-rate and sleep insights.',129,'https://images.unsplash.com/photo-1523275335684-37898b6baf30','Vela',true,3.9,38,'Suspicious',4,1,2,1,1),
('44444444-4444-4444-8444-444444444444','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','Lumina Desk Light','lumina-desk-light','Full-spectrum task light with USB-C charging.',49,'https://images.unsplash.com/photo-1507473885765-e6ed057f782c','Lumina',true,4.5,82,'Highly Trusted',2,2,0,0,0),
('55555555-5555-4555-8555-555555555555','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','TerraCast Skillet','terracast-skillet','Pre-seasoned cast iron skillet.',62,'https://images.unsplash.com/photo-1584990347449-a8e4fcea403b','TerraCast',true,4.2,71,'Trusted',2,2,0,0,0),
('66666666-6666-4666-8666-666666666666','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3','Nimble Trail Pack','nimble-trail-pack','Water-resistant 24L daypack.',74,'https://images.unsplash.com/photo-1553062407-98eeb64c6a62','Nimble',true,4.4,79,'Trusted',2,2,0,0,0),
('77777777-7777-4777-8777-777777777777','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','Sonora Mini Speaker','sonora-mini-speaker','Compact water-resistant Bluetooth speaker.',55,'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1','Sonora',true,4.1,66,'Trusted',0,0,0,0,0),
('88888888-8888-4888-8888-888888888888','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','CloudRest Pillow','cloudrest-pillow','Adjustable shredded foam pillow.',44,'https://images.unsplash.com/photo-1584100936595-c0654b55a2e2','CloudRest',true,3.7,54,'Moderate Risk',0,0,0,0,0)
on conflict(id) do nothing;

insert into public.trust_score_history(product_id,trust_score,authenticity_component,verified_purchase_component,
  rating_consistency_component,review_volume_component,moderation_component,suspicious_activity_penalty,
  verified_purchase_score,genuine_review_score,reviewer_credibility_component,review_quality_component,seller_reliability_component)
select id,trust_score,70,75,78,68,65,0,75,70,65,68,50 from public.products p
where p.id in('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444',
  '55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666',
  '77777777-7777-4777-8777-777777777777','88888888-8888-4888-8888-888888888888');

do $$
declare customer_id uuid;
begin
  select id into customer_id from public.profiles where role::text='customer' order by created_at limit 1;
  if customer_id is null then
    raise notice 'Create a customer through Supabase Auth, then rerun seed.sql to add purchase/review samples.';
    return;
  end if;
  insert into public.purchases(id,user_id,product_id,order_reference,status,purchase_date) values
  ('99999999-1111-4111-8111-111111111111',customer_id,'11111111-1111-4111-8111-111111111111','DEMO-A1001','completed',now()-interval '30 days'),
  ('99999999-1111-4111-8111-222222222222',customer_id,'22222222-2222-4222-8222-222222222222','DEMO-A1002','completed',now()-interval '25 days'),
  ('99999999-1111-4111-8111-333333333333',customer_id,'33333333-3333-4333-8333-333333333333','DEMO-A1003','completed',now()-interval '20 days')
  on conflict(id) do nothing;
  insert into public.reviews(id,user_id,product_id,purchase_id,rating,title,review_text) values
  ('99999999-2222-4222-8222-111111111111',customer_id,'11111111-1111-4111-8111-111111111111','99999999-1111-4111-8111-111111111111',5,'Comfortable during long edits','I used these headphones for three-hour editing sessions. The ear cups remained comfortable, although keyboard clicks still came through the noise cancellation.'),
  ('99999999-2222-4222-8222-222222222222',customer_id,'22222222-2222-4222-8222-222222222222','99999999-1111-4111-8111-222222222222',1,'Promotional wording without kettle detail','BEST PRODUCT!!! BUY NOW MUST BUY BEST EVER PERFECT PRODUCT and everyone should order immediately from this link https://example.invalid/deal.'),
  ('99999999-2222-4222-8222-333333333333',customer_id,'33333333-3333-4333-8333-333333333333','99999999-1111-4111-8111-333333333333',1,'Repeated compensated promotion','BEST PRODUCT!!! BUY NOW MUST BUY BEST EVER PERFECT PRODUCT and everyone should order immediately from this link https://example.invalid/deal.')
  on conflict(user_id,product_id) do nothing;
  update public.reviews set analysis_status='completed',explanation_status='completed',moderation_status='approved',
    model_prediction='genuine',model_probability=10,model_confidence=90,rule_score=10,text_risk_score=8,
    behaviour_risk_score=12,similarity_risk_score=0,product_anomaly_score=0,classifier_model_version='reviewguard-rules-v1.0.0',
    prediction_created_at=now(),ai_label='genuine',fake_probability=10,authenticity_score=90,confidence_score=90,
    sentiment='positive',explanation_summary='Specific, balanced usage detail produced a low deterministic risk score.',
    groq_explanation='{"explanationSummary":"Specific, balanced usage detail produced a low deterministic risk score.","limitations":"Seeded explanation for local UI demonstration only."}',
    analyzed_at=now(),analysed_at=now() where id='99999999-2222-4222-8222-111111111111';
  update public.reviews set analysis_status='completed',explanation_status='completed',moderation_status='flagged',
    model_prediction='suspicious',model_probability=48,model_confidence=82,rule_score=48,text_risk_score=76,
    behaviour_risk_score=35,similarity_risk_score=0,product_anomaly_score=15,classifier_model_version='reviewguard-rules-v1.0.0',
    prediction_created_at=now(),ai_label='suspicious',fake_probability=48,authenticity_score=52,confidence_score=82,
    sentiment='positive',explanation_summary='Several promotional and relevance signals warrant human review.',
    detected_signals='[{"name":"Promotional wording","severity":"high","description":"Deterministic phrase matches contributed risk.","evidence":"BUY NOW MUST BUY"}]',
    groq_explanation='{"explanationSummary":"Several promotional and relevance signals warrant human review.","limitations":"Seeded explanation for local UI demonstration only."}',
    analyzed_at=now(),analysed_at=now() where id='99999999-2222-4222-8222-222222222222';
  update public.reviews set analysis_status='completed',explanation_status='completed',moderation_status='flagged',
    model_prediction='likely_fake',model_probability=84,model_confidence=92,rule_score=84,text_risk_score=92,
    behaviour_risk_score=68,similarity_risk_score=100,product_anomaly_score=62,classifier_model_version='reviewguard-rules-v1.0.0',
    prediction_created_at=now(),ai_label='likely_fake',fake_probability=84,authenticity_score=16,confidence_score=92,
    sentiment='positive',explanation_summary='Promotional wording and an exact cross-product duplicate produced high deterministic risk.',
    detected_signals='[{"name":"Exact duplicate","severity":"high","description":"The same text appears on another product.","evidence":"100% normalized text match"}]',
    groq_explanation='{"explanationSummary":"Promotional wording and an exact cross-product duplicate produced high deterministic risk.","limitations":"Seeded explanation for local UI demonstration only."}',
    analyzed_at=now(),analysed_at=now() where id='99999999-2222-4222-8222-333333333333';
  insert into public.review_feature_analysis(review_id,review_length_score,repetition_score,promotional_language_score,
    capitalization_score,punctuation_score,spam_link_score,rating_sentiment_mismatch_score,generic_language_score,
    product_relevance_score,exact_duplicate_score,near_duplicate_score,review_frequency_score,account_age_risk_score,
    rating_extremity_score,unverified_purchase_risk_score,product_review_burst_score,reviewer_credibility_score,detected_rules,extracted_features)
  select id,case model_prediction when 'genuine' then 5 else 70 end,case model_prediction when 'genuine' then 5 else 80 end,
    case model_prediction when 'genuine' then 0 else 100 end,case model_prediction when 'genuine' then 0 else 70 end,
    case model_prediction when 'genuine' then 0 else 75 end,case model_prediction when 'genuine' then 0 else 100 end,
    case model_prediction when 'genuine' then 0 else 100 end,case model_prediction when 'genuine' then 10 else 85 end,
    case model_prediction when 'genuine' then 90 else 10 end,case model_prediction when 'likely_fake' then 100 else 0 end,
    case model_prediction when 'likely_fake' then 100 else 0 end,25,10,20,0,10,65,detected_signals,'{}'
  from public.reviews where id in('99999999-2222-4222-8222-111111111111','99999999-2222-4222-8222-222222222222','99999999-2222-4222-8222-333333333333')
  on conflict(review_id) do update set updated_at=now(),detected_rules=excluded.detected_rules,extracted_features=excluded.extracted_features;
  perform public.recalculate_reviewer_credibility(customer_id);
  perform public.recalculate_product_trust('11111111-1111-4111-8111-111111111111');
  perform public.recalculate_product_trust('22222222-2222-4222-8222-222222222222');
  perform public.recalculate_product_trust('33333333-3333-4333-8333-333333333333');
end $$;
