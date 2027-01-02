-- The soft way back for v8_0: switches the new parts off and deletes nothing. Saved rows stay. Use it together with the
-- old dashboard; soft-on.sql switches them on again. The full rollback at the end of the migration file deletes the rows.
begin;
revoke select on public.channel_posts, public.channel_post_events, public.growth_tests, public.lead_followups from authenticated;
revoke execute on function public.channel_post_act(uuid, text, text, text), public.growth_test_set(text, text, text, text, text, text, date), public.lead_followup_set(uuid, text, text, date) from authenticated;
commit;
