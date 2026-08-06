-- PostgreSQL enum values must be committed before they are referenced by later migrations.
alter type public.user_role add value if not exists 'seller';
