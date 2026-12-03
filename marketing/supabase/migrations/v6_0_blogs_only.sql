-- v6.0 (3 Dec 2026, owner instruction): only blogs for now. Videos, graphics and carousels are paused, their pending
-- LinkedIn posts cancelled, the items moved to rejected, and their files removed by engine retire_paused_media
-- (logged in storage_purges with reason paused_format). Automatic clean-up (storage_sweep_live) is switched on.
alter table public.storage_purges drop constraint if exists storage_purges_reason_check;
alter table public.storage_purges add constraint storage_purges_reason_check check (reason in ('superseded_version',
  'src_after_final', 'failed_7d', 'published_cover_copy', 'owner_remove_media', 'one_time', 'paused_format'));
