-- Read only. Run just before and just after a migration, then compare: the same rows mean no existing data, column,
-- policy, grant, function, trigger or scheduled job changed. It returns counts and hashes only, never any content.
-- The four v8_0 tables and their functions are left out, so an applied v8_0 gives exactly the "before" result.
with skip(t) as (values ('channel_posts'), ('channel_post_events'), ('growth_tests'), ('lead_followups')),
fn(f) as (values ('channel_posts_stamp'), ('channel_link_check'), ('channel_pack_save'), ('channel_post_act'), ('channel_post_claim'), ('channel_post_result'), ('growth_test_set'), ('lead_followup_set')),
tab as (select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in (select t from skip)),
parts as (
  select 'rows: ' || relname as part,
    (xpath('/row/n/text()', query_to_xml(format('select count(*) || '' '' || coalesce(md5(string_agg(h, '''' order by h)), '''') as n from (select md5(t::text) h from public.%I t) x', relname), false, true, '')))[1]::text as value from tab
  union all select 'columns', md5(string_agg(concat_ws('|', t.relname, a.attnum, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(d.adbin, d.adrelid)), ',' order by t.relname, a.attnum))
    from tab t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  union all select 'constraints', md5(string_agg(t.relname || pg_get_constraintdef(c.oid), ',' order by t.relname, c.conname)) from pg_constraint c join tab t on t.oid = c.conrelid
  union all select 'indexes', md5(string_agg(pg_get_indexdef(i.indexrelid), ',' order by i.indexrelid::regclass::text)) from pg_index i join tab t on t.oid = i.indrelid
  union all select 'policies', md5(string_agg(concat_ws('|', schemaname, tablename, policyname, cmd, roles::text, qual, with_check), ',' order by schemaname, tablename, policyname)) from pg_policies where tablename not in (select t from skip)
  union all select 'table grants', md5(string_agg(t.relname || coalesce(c.relacl::text, ''), ',' order by t.relname)) from tab t join pg_class c on c.oid = t.oid
  union all select 'functions', md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || p.prosecdef || coalesce(p.proacl::text, ''), ',' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname not in (select f from fn)
  union all select 'triggers', md5(string_agg(pg_get_triggerdef(g.oid), ',' order by t.relname, g.tgname)) from pg_trigger g join tab t on t.oid = g.tgrelid where not g.tgisinternal
  union all select 'scheduled jobs', md5(query_to_xml('select jobid, schedule, command, active, jobname from cron.job order by jobid', false, true, '')::text) where to_regclass('cron.job') is not null
)
select part, value from parts order by part;
