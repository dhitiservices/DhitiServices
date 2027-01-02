-- Made-up data for owner-backup-test.sh and owner-backup-windows-test.py, with the same kinds of parts as the live database.
create role anon; create role authenticated; create role service_role; create role supabase_admin;
create schema auth; create schema extensions; create schema storage; create schema vault; create schema cron;
create table storage.objects (id uuid, metadata jsonb); create table vault.decrypted_secrets (name text, decrypted_secret text); create table auth.users (id uuid primary key, email text);
create table cron.job (jobid int, schedule text, command text, active boolean, jobname text); insert into cron.job values (1, '* * * * *', 'select 1', false, 'x');
create function auth.jwt() returns jsonb language sql stable as $$ select '{"email":"x"}'::jsonb $$;
alter default privileges for role postgres in schema public grant all on tables to authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on tables to anon, service_role;
alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated;
create function public.is_team() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from auth.users u where u.email = auth.jwt() ->> 'email') $$;
create function public.storage_size() returns bigint language sql security definer as $$ select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o $$;
create function public.secret() returns text language sql security definer as $$ select s.decrypted_secret from vault.decrypted_secrets s limit 1 $$;
create function public.touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create table public.companies (id uuid primary key default gen_random_uuid(), name text not null, tags text[] default '{}', weeks integer[] default '{1,2}', note jsonb, amount numeric default 0.3, d date default ((now() at time zone 'Asia/Kolkata'::text))::date, updated_at timestamptz default now(), status text default 'new' check (status in ('new', 'Old', 'cancelled')));
create table public."Zeta_items" (id bigint primary key, company_id uuid references public.companies(id) on delete cascade);
create table public.alpha_empty (id uuid primary key, gone int, kept text); alter table public.alpha_empty drop column gone;
-- one of the v8_0 tables: a backup made after that step must compare it too
create table public.channel_posts (id int primary key, body text); insert into public.channel_posts values (1, 'Made Up Tours post');
create unique index one_open on public.companies (name, d) where (status <> 'cancelled');
create trigger touch before update on public.companies for each row execute function public.touch();
create view public.company_names with (security_invoker = true) as select id, name from public.companies; create view public.counts as select count(*) n from public.companies;
alter table public.companies enable row level security; revoke all on public.companies from authenticated; grant select, update (status) on public.companies to authenticated; grant insert on public.companies to service_role;
create policy "team read" on public.companies for select to authenticated using (public.is_team());
create policy visit on public.companies for insert to anon with check (d = ((now() at time zone 'Asia/Kolkata'::text))::date);
create table public.numbers (id int primary key, x double precision, y real); insert into public.numbers select g, 1.0::float8 / g, 0.1::real * g from generate_series(3, 40) g;
insert into public.companies (name, tags, note, updated_at) select 'Made Up Tours É ' || g, array['a', 'B,"q"'], jsonb_build_object('t', 'line' || chr(10) || g), '2026-12-01 10:00+05:30'::timestamptz + g * interval '1 hour' from generate_series(1, 300) g;
insert into public."Zeta_items" select row_number() over (order by name), id from public.companies;
