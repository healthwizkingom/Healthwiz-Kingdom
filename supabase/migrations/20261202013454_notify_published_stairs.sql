-- Only a cache invalidation signal is broadcast. Readers fetch public fields
-- from the bounded viewport RPC after the publishing transaction commits.
create or replace function hw_private.notify_stair_visibility() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  perform realtime.send('{}'::jsonb,'refresh','world-stairs',false);
  return null;
end $$;
revoke all on function hw_private.notify_stair_visibility() from public, anon, authenticated;
create or replace trigger hw_stair_published after insert on public.hw_shared_stairs
  for each row when (new.status='approved') execute function hw_private.notify_stair_visibility();
create or replace trigger hw_stair_visibility_changed after update of status on public.hw_shared_stairs
  for each row when (old.status is distinct from new.status and (old.status='approved' or new.status='approved'))
  execute function hw_private.notify_stair_visibility();
