-- Undoes soft-off.sql: the same grants as the migration.
begin;
grant select on public.channel_posts, public.channel_post_events, public.growth_tests, public.lead_followups to authenticated;
grant execute on function public.channel_post_act(uuid, text, text, text), public.growth_test_set(text, text, text, text, text, text, date), public.lead_followup_set(uuid, text, text, date) to authenticated;
commit;
