-- Read only. Run just before and just after a migration, then compare: the same rows mean no existing data, column,
-- policy, grant, function, trigger or scheduled job changed. It returns counts and hashes only, never any content.
-- Sorting and access lists do not depend on the server's language or on the order rights were given in, so a restored copy
-- on another computer can be compared too (owner-backup.sh).
-- The four v8_0 tables and their functions are left out, so an applied v8_0 gives exactly the "before" result. A backup must
-- leave nothing out: the backup scripts first run  set dhiti.whole = 'on'.
with skip(t) as (select * from (values ('channel_posts'), ('channel_post_events'), ('growth_tests'), ('lead_followups')) v where current_setting('dhiti.whole', true) is distinct from 'on'),
fn(f) as (select * from (values ('channel_posts_stamp'), ('channel_link_check'), ('channel_pack_save'), ('channel_post_act'), ('channel_post_claim'), ('channel_post_result'), ('growth_test_set'), ('lead_followup_set')) v where current_setting('dhiti.whole', true) is distinct from 'on'),
tab as (select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in (select t from skip)),
parts as (
  select 'rows: ' || relname as part,
    (xpath('/row/n/text()', query_to_xml(format('select count(*) || '' '' || coalesce(md5(string_agg(h, '''' order by h collate "C")), '''') as n from (select md5(t::text) h from public.%I t) x', relname), false, true, '')))[1]::text as value from tab
  union all select 'columns', md5(string_agg(line, ',' order by tn collate "C", attnum)) from (select t.relname tn, a.attnum, concat_ws('|', t.relname, row_number() over (partition by t.oid order by a.attnum), a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(d.adbin, d.adrelid)) line
    from tab t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum) c
  union all select 'constraints', md5(string_agg(t.relname || pg_get_constraintdef(c.oid), ',' order by t.relname collate "C", c.conname collate "C")) from pg_constraint c join tab t on t.oid = c.conrelid
  union all select 'indexes', md5(string_agg(pg_get_indexdef(i.indexrelid), ',' order by i.indexrelid::regclass::text collate "C")) from pg_index i join tab t on t.oid = i.indrelid
  union all select 'policies', md5(string_agg(concat_ws('|', schemaname, tablename, policyname, cmd, roles::text, qual, with_check), ',' order by schemaname collate "C", tablename collate "C", policyname collate "C")) from pg_policies where tablename not in (select t from skip)
  union all select 'table grants', md5(string_agg(t.relname || coalesce((select string_agg(r::text, ' ' order by r::text collate "C") from unnest(coalesce(c.relacl, acldefault('r', c.relowner))) r), ''), ',' order by t.relname collate "C")) from tab t join pg_class c on c.oid = t.oid
  union all select 'row security', md5(string_agg(t.relname || c.relrowsecurity || c.relforcerowsecurity, ',' order by t.relname collate "C")) from tab t join pg_class c on c.oid = t.oid
  union all select 'column grants', md5(string_agg(t.relname || '.' || a.attname || (select string_agg(r::text, ' ' order by r::text collate "C") from unnest(a.attacl) r), ',' order by t.relname collate "C", a.attname collate "C")) from tab t join pg_attribute a on a.attrelid = t.oid and a.attacl is not null and not a.attisdropped
  union all select 'functions', md5(string_agg(p.oid::regprocedure::text || md5(case when p.prokind in ('f', 'p') then pg_get_functiondef(p.oid) else p.prosrc end) || coalesce((select string_agg(r::text, ' ' order by r::text collate "C") from unnest(coalesce(p.proacl, acldefault('f', p.proowner))) r), ''), ',' order by p.oid::regprocedure::text collate "C")) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname not in (select f from fn)
  union all select 'views', md5(string_agg(c.relname || pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '') || coalesce((select string_agg(r::text, ' ' order by r::text collate "C") from unnest(c.relacl) r), ''), ',' order by c.relname collate "C")) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
  union all select 'triggers', md5(string_agg(pg_get_triggerdef(g.oid), ',' order by t.relname collate "C", g.tgname collate "C")) from pg_trigger g join tab t on t.oid = g.tgrelid where not g.tgisinternal
  union all select 'scheduled jobs', md5(query_to_xml('select jobid, schedule, command, active, jobname from cron.job order by jobid', false, true, '')::text) where to_regclass('cron.job') is not null
)
select part, value from parts order by part collate "C";
