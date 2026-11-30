-- v5_storage_sweep_cron (ARCHITECTURE.md v5 addendum C). pg_cron + pg_net call the engine function's storage_sweep
-- every day at 20:40 UTC (02:10 IST) with header x-cron-secret. The secret is generated inside the database, stored
-- only in Vault (engine_cron_secret) and never printed; the function checks it with engine_cron_secret_ok(), which
-- compares hashes inside the database, so the function never reads the secret itself.
--
-- Safety switch: the job asks for a DRY RUN (nothing deleted) until the owner turns deleting on with
--   update public.settings set data = data || '{"storage_sweep_live": true}' where id = 1;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'engine_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'engine_cron_secret',
                                'x-cron-secret header for the engine function (storage_sweep)');
  end if;
end $$;

create or replace function public.engine_cron_secret_ok(p_given text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_given) >= 32 and (
    select extensions.digest(s.decrypted_secret, 'sha256') = extensions.digest(p_given, 'sha256')
    from vault.decrypted_secrets s where s.name = 'engine_cron_secret' limit 1), false);
$$;
revoke all on function public.engine_cron_secret_ok(text) from public, anon, authenticated;
grant execute on function public.engine_cron_secret_ok(text) to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'engine-storage-sweep') then
    perform cron.unschedule('engine-storage-sweep');
  end if;
end $$;

select cron.schedule('engine-storage-sweep', '40 20 * * *', $job$
  select net.http_post(
    url := 'https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/engine',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'engine_cron_secret')),
    body := jsonb_build_object('action', 'storage_sweep', 'payload', jsonb_build_object(
      'dry_run', not coalesce((select (data ->> 'storage_sweep_live')::boolean from public.settings where id = 1), false))),
    timeout_milliseconds := 120000);
$job$);
