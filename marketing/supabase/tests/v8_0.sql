-- Synthetic test of v8_0 on a throwaway local Postgres (supabase/tests/run.sh). Made-up data only; never run on the live project.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('test.jwt', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create function public.is_team() returns boolean language sql stable as $$ select coalesce(auth.jwt() ->> 'team', '') = 'yes' $$;
grant usage on schema auth, public to anon, authenticated, service_role;
create table public.companies (id uuid primary key, name text);
create table public.lead_activity (id uuid primary key default gen_random_uuid(), company_id uuid references public.companies(id) on delete cascade, actor text, action text, from_status text, to_status text, reason text, user_id uuid, created_at timestamptz default now());
insert into public.companies values ('00000000-0000-0000-0000-000000000009', 'Already here');
-- fingerprint.sql before, after one run, after two: nothing that existed may change
\o :outdir/before.txt
\ir fingerprint.sql
\o
\i :migration
\o :outdir/after1.txt
\ir fingerprint.sql
\o
\i :migration
\o :outdir/after2.txt
\ir fingerprint.sql
\o
delete from public.companies;
create function t(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function refuses(q text, needle text, what text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if position(needle in sqlerrm) = 0 then raise exception 'FAILED: % (got: %)', what, sqlerrm; end if;
    raise notice 'ok: %', what; return;
  end;
  raise exception 'FAILED: % (nothing was refused)', what;
end $$;
create function act(ch text, a text, v text default null) returns jsonb language sql as $$ select channel_post_act(id, a, content_sha256, v) from channel_posts where slug = 'made-up-post' and channel = ch and status <> 'cancelled' $$;
insert into companies values ('00000000-0000-0000-0000-000000000001', 'Made Up Tours');

-- who may do what
select refuses($$select channel_pack_save('made-up-post', repeat('a',64), '{"linkedin":{"text":"x"}}')$$, 'not allowed', 'a signed-out caller cannot save a pack');
select set_config('test.jwt', '{"team":"yes"}', false);
select refuses($$select channel_pack_save('made-up-post', repeat('a',64), '{"linkedin":{"text":"x"}}')$$, 'not allowed', 'the dashboard cannot save a pack');
select set_config('test.jwt', '{"role":"service_role"}', false);
select t(channel_pack_save('made-up-post', repeat('a',64), '{"linkedin":{"text":"one"},"newsletter":{"text":"n"},"carousel":{"slides":[]},"instagram":{"caption":"c"}}') #>> '{posts,0,result}' = 'saved', 'a pack saves four channels');
select t((select count(*) from channel_posts) = 4, 'four rows');
select t((select bool_and(x ->> 'result' = 'unchanged') from jsonb_array_elements(channel_pack_save('made-up-post', repeat('a',64), '{"linkedin":{"text":"one"},"newsletter":{"text":"n"},"carousel":{"slides":[]},"instagram":{"caption":"c"}}') -> 'posts') x), 'saving the same pack again changes nothing');
select t((select count(*) from channel_posts) = 4, 'still four rows');
select refuses($$select act('linkedin','approve')$$, 'not allowed', 'the engine cannot approve');
select t((select channel_post_claim(id, content_sha256) ->> 'reason' from channel_posts where channel = 'linkedin') = 'not_approved', 'an unapproved post cannot be claimed');

-- approval is for the exact text
select set_config('test.jwt', '{"team":"yes"}', false);
select refuses($$select channel_post_act(id, 'approve', repeat('b',64)) from channel_posts where channel='linkedin'$$, 'text changed', 'a yes for another text is refused');
select refuses($$select act('linkedin','posted','https://www.linkedin.com/posts/made-up')$$, 'approve it first', 'cannot mark as posted before approval');
select t(act('linkedin','approve') ->> 'status' = 'approved', 'approve');
select t((select status from channel_posts where channel='newsletter') = 'pending_review', 'the other channels still wait');
select t(act('newsletter','changes','Shorter opening') ->> 'status' = 'changes_requested', 'ask for changes');
select set_config('test.jwt', '{"role":"service_role"}', false);
select t(channel_pack_save('made-up-post', repeat('a',64), '{"linkedin":{"text":"two"}}') #>> '{posts,0,result}' = 'kept_approved', 'an approved post is never overwritten');
select t(channel_pack_save('made-up-post', repeat('a',64), '{"newsletter":{"text":"shorter"}}') #>> '{posts,0,result}' = 'updated', 'a sent-back post takes the new text');
select t((select status || version from channel_posts where channel='newsletter') = 'pending_review2', 'and waits for a new yes');

-- simulated posting: due date, one claim, lost answer, bounded tries, no double post
select t((select channel_post_claim(id, content_sha256) ->> 'reason' from channel_posts where channel = 'linkedin') = 'not_due', 'no date, no posting');
select set_config('test.jwt', '{"team":"yes"}', false);
select refuses($$select act('linkedin','schedule','2020-01-01')$$, 'today or a later day', 'a past day is refused');
select t(act('linkedin','schedule', ((now() at time zone 'Asia/Kolkata')::date)::text) ->> 'status' = 'approved', 'give it a date');
select set_config('test.jwt', '{"role":"service_role"}', false);
create temp table c1 as select channel_post_claim(id, content_sha256) r from channel_posts where channel='linkedin';
select t((select (r ->> 'ok')::boolean from c1), 'first claim');
select t((select channel_post_claim(id, content_sha256) ->> 'reason' from channel_posts where channel='linkedin') = 'claimed', 'a second run cannot claim it');
select t((select r ->> 'previous_outcome' from c1) = 'none', 'nothing came before the first claim');
update channel_posts set claimed_at = now() - interval '20 minutes' where channel='linkedin';
select set_config('test.jwt', '{"team":"yes"}', false);
select refuses($$select act('linkedin','undo')$$, 'gave no answer', 'a lost answer cannot be undone away');
select refuses($$select act('linkedin','cancel')$$, 'gave no answer', 'nor dropped');
select set_config('test.jwt', '{"role":"service_role"}', false);
create temp table c2 as select channel_post_claim(id, content_sha256) r from channel_posts where channel='linkedin';
select t((select r ->> 'claim_key' from c1) = (select r ->> 'claim_key' from c2), 'after a lost answer the same key comes back, so the post can be looked up');
select t((select r ->> 'previous_outcome' from c2) = 'unknown', 'and the publisher is told the first try has no known result');
select t((select channel_post_result(id, claim_key, null, 'simulated: rate limit') ->> 'status' from channel_posts where channel='linkedin') = 'failed', 'a known failure is recorded');
create temp table c3 as select channel_post_claim(id, content_sha256) r from channel_posts where channel='linkedin';
select t((select (r ->> 'attempt')::int from c3) = 3, 'third try');
select t((select channel_post_result(id, claim_key, 'https://example.com/posts/1') ->> 'status' from channel_posts where channel='linkedin') = 'posted', 'posted');
select t((select channel_post_result(id, null, 'https://example.com/posts/1') ->> 'status' from channel_posts where channel='linkedin') = 'posted', 'the same result again is fine');
select t((select channel_post_claim(id, content_sha256) ->> 'reason' from channel_posts where channel='linkedin') = 'already_posted', 'a retry after success does not post again');
select t((select channel_pack_save('made-up-post', repeat('a',64), '{"linkedin":{"text":"three"}}') #>> '{posts,0,result}') = 'kept_posted', 'a posted post is never overwritten');
select set_config('test.jwt', '{"team":"yes"}', false);
select refuses($$select act('linkedin','cancel')$$, 'already posted', 'cannot cancel what is out');
select refuses($$select act('linkedin','posted','https://example.com/other')$$, 'another link', 'a second link is refused');
select t(act('linkedin','fix_link','https://www.linkedin.com/feed/update/made-up') ->> 'posted_url' like '%linkedin.com%', 'a wrong link can be corrected');
select refuses($$select act('linkedin','fix_link','https://www.linkedin.com.example.com/x')$$, 'linkedin.com link', 'but only to the right site');
select t((select note from channel_post_events where action = 'fix_link') = 'was https://example.com/posts/1', 'the old link stays in the history');
-- a person settles a lost answer
select act('carousel','approve'); select act('carousel','schedule', ((now() at time zone 'Asia/Kolkata')::date)::text);
select set_config('test.jwt', '{"role":"service_role"}', false);
select channel_post_claim(id, content_sha256) from channel_posts where channel='carousel';
update channel_posts set claimed_at = now() - interval '20 minutes' where channel='carousel';
select set_config('test.jwt', '{"team":"yes"}', false);
select t(act('carousel','not_posted') ->> 'status' = 'failed', 'a person says it did not go out');
select t(act('carousel','cancel') ->> 'status' = 'cancelled', 'then it can be dropped');
-- new words start clean; the same words follow a newer article
update channel_posts set attempts = 3, status = 'failed', last_error = 'x' where channel='newsletter';
select set_config('test.jwt', '{"role":"service_role"}', false);
select t(channel_pack_save('made-up-post', repeat('c',64), '{"newsletter":{"text":"shorter"}}') #>> '{posts,0,result}' = 'unchanged', 'same words, newer article');
select t((select source_sha256 from channel_posts where channel='newsletter') = repeat('c',64), 'the article version follows');
select channel_pack_save('made-up-post', repeat('c',64), '{"newsletter":{"text":"new words"}}');
select t((select attempts = 0 and scheduled_for is null and status = 'pending_review' from channel_posts where channel='newsletter'), 'new words get new tries');
select set_config('test.jwt', '{"team":"yes"}', false);
-- manual path and no tries left
select act('instagram','approve'); select act('instagram','schedule', ((now() at time zone 'Asia/Kolkata')::date)::text);
update channel_posts set attempts = 3, status = 'failed', last_error = 'x' where channel='instagram';
select set_config('test.jwt', '{"role":"service_role"}', false);
select t((select channel_post_claim(id, content_sha256) ->> 'reason' from channel_posts where channel='instagram') = 'no_tries_left', 'three tries at most');
select set_config('test.jwt', '{"team":"yes"}', false);
select refuses($$select act('instagram','posted','https://www.google.com/')$$, 'instagram.com link', 'a link to another site is refused');
select t(act('instagram','posted','https://www.instagram.com/p/made-up/') ->> 'status' = 'posted', 'a person can post it by hand and paste the link');
select t((select count(*) from channel_post_events) >= 12, 'every step is in the history');

-- growth tests and follow-ups
select t(growth_test_set('ctr:/x/', 'Rewrite title', 'planned', 'e', 'm') ->> 'status' = 'planned', 'plan a test');
select refuses($$select growth_test_set('ctr:/x/', 'Rewrite title', 'worked')$$, 'what the numbers showed', 'no result without numbers');
select t(growth_test_set('ctr:/x/', 'Rewrite title', 'worked', '', '', 'Click rate 1% to 2%') ->> 'evidence' = 'e', 'close it, evidence kept');
select t(lead_followup_set('00000000-0000-0000-0000-000000000001', 'Asha', 'Call', current_date) ->> 'next_step' = 'Call', 'follow-up saved');
select refuses($$select lead_followup_set('00000000-0000-0000-0000-000000000001', '', '', current_date)$$, 'next step', 'a date needs a step');
delete from companies; select t((select count(*) from lead_followups) = 0, 'deleting a lead deletes its follow-up');

-- grants: signed-in people read through RLS and cannot write; visitors see nothing
set role authenticated;
select refuses($$insert into channel_posts (slug, channel, body, source_sha256) values ('x','linkedin','{}',repeat('a',64))$$, 'permission denied', 'no direct writes');
select refuses($$select channel_post_claim(gen_random_uuid(), 'x')$$, 'permission denied', 'claim is not for the dashboard');
select t((select count(*) from channel_posts) = 4, 'the team reads');
select set_config('test.jwt', '{}', false); select t((select count(*) from channel_posts) = 0, 'others read nothing');
set role anon;
select refuses($$select count(*) from channel_posts$$, 'permission denied', 'visitors have no access');

-- the rollback lines of the migration file itself put the database back
reset role;
insert into public.companies values ('00000000-0000-0000-0000-000000000009', 'Already here'); truncate public.lead_activity;
\i :outdir/rollback.sql
select t(to_regclass('public.channel_posts') is null and to_regclass('public.lead_followups') is null and not exists (select 1 from pg_proc where proname in ('channel_post_act', 'channel_posts_stamp', 'lead_followup_set')), 'the rollback removes every v8 part');
drop function act(text, text, text), refuses(text, text, text), t(boolean, text); -- this test's own helpers
\o :outdir/after3.txt
\ir fingerprint.sql
\o
