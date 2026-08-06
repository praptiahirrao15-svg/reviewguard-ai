param([switch]$SkipAnalysis)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$environment = @{}
Get-Content (Join-Path $projectRoot '.env') | Where-Object { $_ -match '^[A-Z0-9_]+=' } | ForEach-Object {
  $pair = $_ -split '=', 2
  $environment[$pair[0]] = $pair[1]
}
$url = $environment['SUPABASE_URL']
$serviceKey = $environment['SUPABASE_SERVICE_ROLE_KEY']
$anonKey = $environment['SUPABASE_ANON_KEY']
if (-not $url -or -not $serviceKey -or -not $anonKey) { throw 'Server-side Supabase values are required in the local .env file.' }
$serviceHeaders = @{ apikey = $serviceKey; Authorization = "Bearer $serviceKey"; 'Content-Type' = 'application/json' }

function Invoke-Json([string]$Method, [string]$Uri, [hashtable]$Headers, $Body = $null, [string]$Prefer = '') {
  $request = @{ Method = $Method; Uri = $Uri; Headers = $Headers }
  if ($null -ne $Body) { $request.Body = ($Body | ConvertTo-Json -Depth 12 -Compress) }
  if ($Prefer) { $request.Headers = $Headers.Clone(); $request.Headers['Prefer'] = $Prefer }
  Invoke-RestMethod @request
}

function Ensure-DemoUser([string]$Email, [string]$Name, [string]$Role) {
  $password = "Aa9!$([guid]::NewGuid().ToString('N'))"
  $listing = Invoke-Json GET "$url/auth/v1/admin/users?page=1&per_page=1000" $serviceHeaders
  $user = $listing.users | Where-Object { $_.email -eq $Email } | Select-Object -First 1
  $metadataRole = if ($Role -eq 'admin') { 'customer' } else { $Role }
  if ($null -eq $user) {
    $user = Invoke-Json POST "$url/auth/v1/admin/users" $serviceHeaders @{
      email = $Email; password = $password; email_confirm = $true
      user_metadata = @{ full_name = $Name; role = $metadataRole }
    }
  } else {
    $user = Invoke-Json PUT "$url/auth/v1/admin/users/$($user.id)" $serviceHeaders @{
      password = $password; email_confirm = $true; user_metadata = @{ full_name = $Name; role = $metadataRole }
    }
  }
  Invoke-Json PATCH "$url/rest/v1/profiles?id=eq.$($user.id)" $serviceHeaders @{ full_name = $Name; role = $Role; account_status = 'active' } 'return=minimal' | Out-Null
  [pscustomobject]@{ id = $user.id; email = $Email; password = $password; role = $Role }
}

function Sign-In($Account) {
  Invoke-Json POST "$url/auth/v1/token?grant_type=password" @{ apikey = $anonKey; 'Content-Type' = 'application/json' } @{ email = $Account.email; password = $Account.password }
}

function Upsert([string]$Table, $Body) {
  Invoke-Json POST "$url/rest/v1/$Table`?on_conflict=id" $serviceHeaders $Body 'resolution=merge-duplicates,return=representation'
}

$customer = Ensure-DemoUser 'phase1.customer@example.com' 'Phase One Customer' 'customer'
$seller = Ensure-DemoUser 'phase1.seller@example.com' 'Phase One Seller' 'seller'
$administrator = Ensure-DemoUser 'phase1.admin@example.com' 'Phase One Administrator' 'admin'
$category = @(Invoke-Json GET "$url/rest/v1/categories?select=id&order=created_at.asc&limit=1" $serviceHeaders)[0]
if (-not $category.id) { throw 'At least one product category is required before running the demo.' }

$products = @(
  @{ id = '41000000-0000-4000-8000-000000000001'; name = 'Northstar Transit Headphones'; slug = 'phase1-northstar-transit-headphones'; brand = 'Northstar Labs'; category = 'Electronics'; description = 'Fictional wireless headphones with padded ear cushions, Bluetooth multipoint, and measured battery status.'; price = 129.00; image_url = 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80' },
  @{ id = '41000000-0000-4000-8000-000000000002'; name = 'Aster Trail Bottle'; slug = 'phase1-aster-trail-bottle'; brand = 'Aster Outdoor'; category = 'Outdoors'; description = 'Fictional insulated stainless-steel bottle with a locking lid and removable silicone grip.'; price = 32.00; image_url = 'https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=900&q=80' },
  @{ id = '41000000-0000-4000-8000-000000000003'; name = 'Luma Desk Lamp'; slug = 'phase1-luma-desk-lamp'; brand = 'Luma Works'; category = 'Home'; description = 'Fictional adjustable desk lamp with three colour temperatures, a dimmer, and a weighted base.'; price = 58.00; image_url = 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=80' },
  @{ id = '41000000-0000-4000-8000-000000000004'; name = 'Morrow Travel Keyboard'; slug = 'phase1-morrow-travel-keyboard'; brand = 'Morrow Office'; category = 'Electronics'; description = 'Fictional compact travel keyboard with low-profile keys, USB-C charging, and a folding protective cover.'; price = 74.00; image_url = 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=900&q=80' }
)
$demoIds = ($products | ForEach-Object { $_.id }) -join ','
Invoke-Json DELETE "$url/rest/v1/products?id=in.($demoIds)" $serviceHeaders $null 'return=minimal' | Out-Null
foreach ($product in $products) {
  $product.category_id = $category.id; $product.seller_id = $seller.id; $product.seller_display_name = 'Phase One Seller'
  $product.seller_reliability_score = 50; $product.is_active = $true; $product.average_rating = 0; $product.trust_score = 50
  $product.trust_level = 'Moderate Risk'; $product.total_reviews = 0; $product.genuine_reviews = 0; $product.suspicious_reviews = 0
  $product.fake_reviews = 0; $product.likely_fake_reviews = 0
  Upsert products $product | Out-Null
}

$purchases = @(
  @{ id = '42000000-0000-4000-8000-000000000001'; product_id = $products[0].id; order_reference = 'PHASE1-ORDER-001' },
  @{ id = '42000000-0000-4000-8000-000000000002'; product_id = $products[1].id; order_reference = 'PHASE1-ORDER-002' },
  @{ id = '42000000-0000-4000-8000-000000000003'; product_id = $products[2].id; order_reference = 'PHASE1-ORDER-003' },
  @{ id = '42000000-0000-4000-8000-000000000004'; product_id = $products[3].id; order_reference = 'PHASE1-ORDER-004' }
)
foreach ($purchase in $purchases) {
  $purchase.user_id = $customer.id; $purchase.status = 'completed'; $purchase.purchase_date = (Get-Date).AddDays(-14).ToUniversalTime().ToString('o')
  Upsert purchases $purchase | Out-Null
}

$promotionalText = 'BEST PRODUCT BEST PRODUCT BEST PRODUCT!!! BUY NOW at https://example.invalid/deal MUST BUY BEST EVER PERFECT PRODUCT 100% RECOMMEND BEST PRODUCT BEST PRODUCT!!!'
$reviews = @(
  @{ id = '43000000-0000-4000-8000-000000000001'; product_id = $products[0].id; purchase_id = $purchases[0].id; rating = 1; title = 'Connection failed repeatedly'; review_text = 'After two weeks the Northstar headphones still felt comfortable, but Bluetooth failed three times on my laptop and the battery fell by half during one train journey. I requested a replacement because the connection problem continued.' },
  @{ id = '43000000-0000-4000-8000-000000000002'; product_id = $products[1].id; purchase_id = $purchases[1].id; rating = 1; title = 'Locking lid leaked on the trail'; review_text = 'The Aster bottle kept water cold for six hours, but the locking lid leaked inside my backpack twice. The silicone grip was useful, although I stopped carrying it until the seal could be replaced.' },
  @{ id = '43000000-0000-4000-8000-000000000003'; product_id = $products[2].id; purchase_id = $purchases[2].id; rating = 1; title = 'MUST BUY THIS BEST PRODUCT'; review_text = $promotionalText },
  @{ id = '43000000-0000-4000-8000-000000000004'; product_id = $products[3].id; purchase_id = $purchases[3].id; rating = 1; title = 'MUST BUY THIS BEST PRODUCT'; review_text = $promotionalText }
)
Invoke-Json PATCH "$url/rest/v1/review_rate_limits?user_id=eq.$($customer.id)" $serviceHeaders @{ window_started_at = (Get-Date).ToUniversalTime().ToString('o'); submission_count = 0; analysis_count = 0 } 'return=minimal' | Out-Null

$analysisResults = @()
if (-not $SkipAnalysis) {
  $customerSession = Sign-In $customer
  $customerHeaders = @{ apikey = $anonKey; Authorization = "Bearer $($customerSession.access_token)"; 'Content-Type' = 'application/json' }
  foreach ($review in $reviews) {
    $review.user_id = $customer.id; $review.analysis_status = 'processing'; $review.moderation_status = 'pending'
    Upsert reviews $review | Out-Null
    $analysisResults += Invoke-Json POST "$url/functions/v1/analyze-review" $customerHeaders @{ reviewId = $review.id }
  }
  Start-Sleep -Seconds 3
  $administratorSession = Sign-In $administrator
  $administratorHeaders = @{ apikey = $anonKey; Authorization = "Bearer $($administratorSession.access_token)"; 'Content-Type' = 'application/json' }
  $historyBeforeRows = Invoke-Json GET "$url/rest/v1/trust_score_history?select=id&product_id=eq.$($products[2].id)" $serviceHeaders
  $historyBefore = $historyBeforeRows.Count
  $decision = Invoke-Json POST "$url/rest/v1/rpc/record_admin_decision" $administratorHeaders @{
    target_review_id = $reviews[2].id; target_decision = 'likely_fake'
    decision_override_reason = 'Promotional duplicate evidence requires a stricter final classification.'
    decision_notes = 'Phase 1 closed-loop demonstration decision.'; target_used_for_training = $true; hide_review = $false
  }
  $finalDecisionAlert = Invoke-Json POST "$url/functions/v1/send-review-alert" $administratorHeaders @{
    reviewId = $reviews[2].id; alertType = 'final_likely_fake'
  }
  $historyAfterRows = Invoke-Json GET "$url/rest/v1/trust_score_history?select=id&product_id=eq.$($products[2].id)" $serviceHeaders
  $historyAfter = $historyAfterRows.Count
} else {
  foreach ($review in $reviews) {
    $review.user_id = $customer.id; $review.analysis_status = 'processing'; $review.moderation_status = 'pending'
    Upsert reviews $review | Out-Null
  }
}

$reviewSummary = Invoke-Json GET "$url/rest/v1/reviews?select=id,model_prediction,model_probability,model_confidence,explanation_status,final_label,moderation_status&user_id=eq.$($customer.id)&order=created_at.asc" $serviceHeaders
$productSummary = Invoke-Json GET "$url/rest/v1/products?select=id,name,trust_score,trust_level,total_reviews&seller_id=eq.$($seller.id)&order=name.asc" $serviceHeaders
$alertSummary = Invoke-Json GET "$url/rest/v1/email_alerts?select=id,review_id,alert_type,delivery_status,resend_message_id,error_message&review_id=eq.$($reviews[3].id)&order=created_at.desc&limit=1" $serviceHeaders
$decisionSummary = Invoke-Json GET "$url/rest/v1/admin_decisions?select=id,review_id,original_prediction,original_probability,final_decision,retraining_status&review_id=eq.$($reviews[2].id)&order=created_at.desc&limit=1" $serviceHeaders

[pscustomobject]@{
  accounts = @(
    [pscustomobject]@{ id = $customer.id; email = $customer.email; role = $customer.role }
    [pscustomobject]@{ id = $seller.id; email = $seller.email; role = $seller.role }
    [pscustomobject]@{ id = $administrator.id; email = $administrator.email; role = $administrator.role }
  )
  reviews = $reviewSummary; products = $productSummary; latestAlert = $alertSummary; latestDecision = $decisionSummary
  trustHistoryRowsBeforeDecision = if ($SkipAnalysis) { $null } else { $historyBefore }
  trustHistoryRowsAfterDecision = if ($SkipAnalysis) { $null } else { $historyAfter }
  analysisCalls = if ($SkipAnalysis) { 0 } else { $analysisResults.Count }
  credentialNote = 'Passwords were generated in memory and were not printed or written. Use Supabase Auth to send a reset link before interactive login.'
} | ConvertTo-Json -Depth 10
