-- Phase 1 role boundary: only active/warned customer profiles may create browser reviews.
drop policy if exists reviews_owner_insert on public.reviews;
create policy reviews_owner_insert on public.reviews for insert to authenticated with check(
  user_id=auth.uid() and exists(
    select 1 from public.profiles p where p.id=auth.uid() and p.role::text='customer' and p.account_status in('active','warned')
  )
);
